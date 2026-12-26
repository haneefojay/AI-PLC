"""Records a program's internal values while a scenario runs (ADR-0019, internal-values.v1).

Reads happen in their own task, never in the step loop: a slow or failed read delays nothing. One
read is asked for after each simulation step. If the last one has not finished, the step is skipped.
A failed read leaves a gap; repeated failures end the recording, never the run.
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Callable, Sequence
from types import TracebackType
from typing import Protocol, Self

import structlog

from aiplc_plc.debug import DebugReader, DebugReadError, DebugReading, WatchedVariable
from aiplc_simulator.driver.protocol import Internals

log = structlog.get_logger("aiplc.sandbox.internals")

#: Failed reads in a row that end the recording. The program needs a moment to start.
MAX_FAILURES = 40
#: Connections opened for one scenario.
MAX_CONNECTIONS = 3


class Reader(Protocol):
    """What the recorder needs from :class:`~aiplc_plc.debug.DebugReader`."""

    @property
    def is_open(self) -> bool: ...

    async def read(self) -> DebugReading: ...

    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None: ...


class ReadsInternals(Protocol):
    """A runtime whose variables can be read (:class:`~aiplc_plc.runtime.OpenPlcV4Adapter`)."""

    def debug_reader(self, watched: Sequence[WatchedVariable]) -> DebugReader: ...


class InternalsRecorder:
    """Reads after each step and sends the reads in chunks."""

    def __init__(
        self,
        connect: Callable[[], Reader],
        send: Callable[[Internals], None],
        names: Sequence[str],
        scenario: str,
        *,
        step_ms: int,
        chunk_ms: int,
    ) -> None:
        self._connect = connect
        self._send = send
        self._names = tuple(names)
        self._scenario = scenario
        self._step_ms = step_ms
        self._per_chunk = max(1, chunk_ms // step_ms)
        self._due = asyncio.Event()
        self._step = (0, 0.0)
        self._t: list[int] = []
        self._rows: list[tuple[bool | int, ...]] = []
        self._failures = 0
        self._task: asyncio.Task[None] | None = None

    def start(self) -> None:
        self._task = asyncio.create_task(self._record())

    def on_step(self, index: int) -> None:
        """Called by the step loop, which it must not delay: this only sets a flag."""
        self._step = (index, asyncio.get_running_loop().time())
        self._due.set()

    async def stop(self) -> None:
        """End the recording and send what is left. Never raises."""
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
        try:
            self._flush()
        except Exception:
            # Display only: the scenario is over and its trace must still be sent.
            log.exception("internals.failed", scenario=self._scenario)

    async def _record(self) -> None:
        try:
            for _ in range(MAX_CONNECTIONS):
                with contextlib.suppress(DebugReadError):
                    async with self._connect() as reader:
                        await self._read(reader)
                if self._failures >= MAX_FAILURES:
                    break
            log.warning("internals.stopped", scenario=self._scenario, failures=self._failures)
        except Exception:
            # Display only: whatever goes wrong here must not end the run.
            log.exception("internals.failed", scenario=self._scenario)

    async def _read(self, reader: Reader) -> None:
        clock = asyncio.get_running_loop().time
        while reader.is_open and self._failures < MAX_FAILURES:
            await self._due.wait()
            self._due.clear()
            index, at = self._step
            asked = clock()
            try:
                reading = await reader.read()
                # A partial row would invalidate the whole chunk during transposition.
                if len(reading.values) != len(self._names):
                    raise DebugReadError("Incomplete internal values.")
            except DebugReadError:
                self._failures += 1
                continue
            self._failures = 0
            # When the runtime answered, on the scenario's clock: halfway between the two ends.
            t = index * self._step_ms + round(((asked + clock()) / 2 - at) * 1000)
            if self._t and t <= self._t[-1]:
                continue
            self._t.append(t)
            self._rows.append(reading.values)
            if len(self._t) >= self._per_chunk:
                self._flush()

    def _flush(self) -> None:
        if not self._t:
            return
        columns = zip(*self._rows, strict=True)
        values = {name: list(column) for name, column in zip(self._names, columns, strict=True)}
        self._send(Internals(scenario=self._scenario, t_ms=self._t, values=values))
        self._t, self._rows = [], []
