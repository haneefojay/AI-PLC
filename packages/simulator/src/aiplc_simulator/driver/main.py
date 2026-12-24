"""The sandbox driver: runs one verification's scenarios inside a run sandbox (ADR-0016).

It runs in the trusted container of a sandbox pair, with no network interface but loopback.
The untrusted runtime container shares that namespace. The driver reads one ``job`` from stdin,
checks the plant against its pinned version, bootstraps the runtime with the per-run credentials
and certificate, and runs every scenario through :class:`~aiplc_simulator.runner.ScenarioRunner`
with the plant listening on ``127.0.0.1``. It streams live samples and each judged trace to stdout,
one protocol message per line (docs/specs/sandbox-protocol.md); logs go to stderr.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import ssl
import sys
from collections.abc import Awaitable, Callable, Mapping
from types import TracebackType
from typing import BinaryIO, Protocol, Self

import structlog

from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.debug import WatchedVariable
from aiplc_plc.diagnostics import CompilerIdentity
from aiplc_plc.errors import (
    PlcError,
    RuntimeBuildError,
    RuntimeUnavailableError,
)
from aiplc_plc.runtime import OpenPlcV4Adapter
from aiplc_simulator.driver.internals import InternalsRecorder, ReadsInternals
from aiplc_simulator.driver.protocol import (
    MAX_INBOUND_LINE,
    MAX_OUTBOUND_LINE,
    Done,
    DriverError,
    ErrorCode,
    Internals,
    Job,
    LiveValue,
    ProtocolError,
    Ready,
    SamplesChunk,
    ScenarioStarted,
    SignalInfo,
    Stop,
    TraceChunk,
    TraceEnd,
    chunk_text,
    dump_line,
    parse_inbound,
)
from aiplc_simulator.errors import PlantNotPolledError
from aiplc_simulator.loader import Plant, PlantDefinitionError, load_plant_document
from aiplc_simulator.runner import (
    PreparedProgram,
    RunnerConfig,
    ScenarioRunner,
    ScenarioRuntime,
    program_sha256,
)
from aiplc_simulator.trace import ToolIdentity, canonical_json, canonical_sha256

log = structlog.get_logger("aiplc.sandbox.driver")

PLANT_HOST = "127.0.0.1"
RUNTIME_READY_TIMEOUT_S = 60.0


class _Abort(Exception):  # noqa: N818 - control flow, carries a protocol error
    def __init__(self, code: ErrorCode, message: str, scenario: str | None = None) -> None:
        super().__init__(message)
        self.code: ErrorCode = code
        self.message = message
        self.scenario = scenario


class _NoCompiler:
    """The worker compiles before the sandbox starts; the driver never compiles."""

    def compile_for_runtime(self, source: str) -> CompiledProgram | CompileResult:
        raise RuntimeError("the sandbox driver does not compile")


class Writer:
    """Writes protocol lines to stdout, one at a time."""

    def __init__(self, stream: BinaryIO) -> None:
        self._stream = stream

    def send(
        self,
        message: Ready
        | ScenarioStarted
        | SamplesChunk
        | Internals
        | TraceChunk
        | TraceEnd
        | DriverError
        | Done,
    ) -> None:
        self._stream.write(dump_line(message, limit=MAX_OUTBOUND_LINE))
        self._stream.flush()


def signal_infos(plant: Plant) -> list[SignalInfo]:
    """The scenario's signals in trace order: I/O tags, then component states."""
    spec = plant.spec
    infos = [SignalInfo(name=p.tag, kind=p.direction, type=p.type) for p in spec.io]
    infos += [SignalInfo(name=n, kind="state", type=kind) for n, kind, _ in spec.state_signals()]
    return infos


class LiveSampler:
    """Decimates samples and sends them in chunks (presentation only)."""

    def __init__(
        self, writer: Writer, scenario: str, *, step_ms: int, every: int, chunk_ms: int
    ) -> None:
        self._writer = writer
        self._scenario = scenario
        self._step_ms = step_ms
        self._every = every
        self._per_chunk = max(1, chunk_ms // (step_ms * every))
        self._t: list[int] = []
        self._values: dict[str, list[LiveValue]] = {}

    def __call__(self, index: int, sample: Mapping[str, bool | int | float]) -> None:
        if index % self._every:
            return
        self._t.append(index * self._step_ms)
        for name, value in sample.items():
            self._values.setdefault(name, []).append(value)
        if len(self._t) >= self._per_chunk:
            self.flush()

    def flush(self) -> None:
        if not self._t:
            return
        self._writer.send(SamplesChunk(scenario=self._scenario, t_ms=self._t, values=self._values))
        self._t, self._values = [], {}


def _tls_context(ca_pem: str) -> ssl.SSLContext:
    context = ssl.create_default_context(cadata=ca_pem)
    context.check_hostname = True
    return context


class SandboxRuntime(ScenarioRuntime, Protocol):
    """What the driver needs from the runtime adapter (the scenario runtime plus start-up)."""

    async def version(self) -> str: ...

    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None: ...


class DebuggableRuntime(SandboxRuntime, ReadsInternals, Protocol):
    """A sandbox runtime whose variables can be read while it runs."""


RuntimeFactory = Callable[[Job], DebuggableRuntime]


def openplc_runtime(job: Job) -> DebuggableRuntime:
    """The real runtime: OpenPLC v4 on loopback, verified with the run's own certificate."""
    return OpenPlcV4Adapter(
        job.runtime.url,
        username=job.runtime.username,
        password=job.runtime.password,
        image=job.runtime.image,
        verify=_tls_context(job.runtime.ca_pem),
    )


async def _wait_for_runtime(runtime: SandboxRuntime) -> str:
    loop = asyncio.get_running_loop()
    deadline = loop.time() + RUNTIME_READY_TIMEOUT_S
    while True:
        try:
            return await runtime.version()
        except RuntimeUnavailableError:
            if loop.time() > deadline:
                raise _Abort("runtime_unavailable", "The PLC runtime did not start.") from None
            await asyncio.sleep(0.25)


def _program(job: Job) -> PreparedProgram:
    if program_sha256(job.program.source) != job.program.sha256:
        raise _Abort("internal", "The program does not match its hash.")
    identity = CompilerIdentity(
        name=job.program.compiler.name, version=job.program.compiler.version
    )
    result = CompileResult(ok=True, diagnostics=[], compiler=identity, duration_ms=0, formatted="")
    compiled = CompiledProgram(
        source=job.program.source, result=result, files=dict(job.program.files)
    )
    return PreparedProgram(
        source=job.program.source,
        compiled=compiled,
        sha256=job.program.sha256,
        compiler=ToolIdentity(name=identity.name, version=identity.version),
    )


def _send_trace(writer: Writer, scenario: str, text: str) -> None:
    chunks = chunk_text(text)
    for index, data in enumerate(chunks):
        writer.send(TraceChunk(scenario=scenario, index=index, data=data))
    writer.send(
        TraceEnd(
            scenario=scenario,
            chunks=len(chunks),
            bytes=len(text.encode("utf-8")),
            sha256=canonical_sha256(text),
        )
    )


def _recorder(
    job: Job, runtime: ReadsInternals, writer: Writer, scenario: str, step_ms: int
) -> InternalsRecorder | None:
    """The recorder of the job's watch list, or None when there is nothing to record."""
    if not job.watch:
        return None
    watched = [WatchedVariable(w.name, w.type, w.array, w.element) for w in job.watch]
    return InternalsRecorder(
        lambda: runtime.debug_reader(watched),
        writer.send,
        [w.name for w in job.watch],
        scenario,
        step_ms=step_ms,
        chunk_ms=job.live.chunk_ms,
    )


async def run_job(
    job: Job, writer: Writer, *, runtime_factory: RuntimeFactory = openplc_runtime
) -> None:
    """Run every scenario of ``job``; raise :class:`_Abort` on a failure the worker must see."""
    try:
        plant = load_plant_document(job.plant, source="job", allow_rig_times=True)
    except PlantDefinitionError as error:
        raise _Abort("plant_mismatch", "The plant definition is not valid.") from error
    if plant.version != job.plant_version:
        raise _Abort("plant_mismatch", "The plant does not match its pinned version.")
    program = _program(job)

    runtime = runtime_factory(job)
    async with runtime:
        version = await _wait_for_runtime(runtime)
        await runtime.status()  # creates the per-run admin and logs in
        writer.send(Ready(runtime_version=version))
        runner = ScenarioRunner(
            _NoCompiler(),  # pyright: ignore[reportArgumentType] - never called
            runtime,
            RunnerConfig(plant_host=PLANT_HOST, bind_host=PLANT_HOST, plant_port=job.modbus_port),
        )
        signals = signal_infos(plant)
        for index, scenario_id in enumerate(job.scenarios):
            scenario = plant.spec.scenario(scenario_id)
            step_ms = plant.spec.timing.step_ms
            writer.send(
                ScenarioStarted(
                    scenario=scenario_id,
                    index=index,
                    total=len(job.scenarios),
                    faults=list(scenario.faults),
                    duration_ms=round(scenario.duration_s * 1000),
                    step_ms=step_ms,
                    signals=signals,
                )
            )
            sampler = LiveSampler(
                writer,
                scenario_id,
                step_ms=step_ms,
                every=job.live.sample_every_steps,
                chunk_ms=job.live.chunk_ms,
            )
            recorder = _recorder(job, runtime, writer, scenario_id, step_ms)

            def on_sample(
                step: int,
                sample: Mapping[str, bool | int | float],
                sampler: LiveSampler = sampler,
                recorder: InternalsRecorder | None = recorder,
            ) -> None:
                sampler(step, sample)
                if recorder is not None:
                    recorder.on_step(step)

            try:
                if recorder is not None:
                    recorder.start()
                trace = await runner.run(
                    plant, program, scenario_id, seed=job.seed, on_sample=on_sample
                )
            except PlantNotPolledError as error:
                raise _Abort("plant_not_polled", str(error), scenario_id) from error
            except RuntimeBuildError as error:
                if error.refusal is not None:
                    raise _Abort("build_refused", error.refusal, scenario_id) from error
                raise _Abort(
                    "build_failed", "The PLC runtime could not build the program.", scenario_id
                ) from error
            except RuntimeUnavailableError as error:
                raise _Abort(
                    "runtime_unavailable", "The PLC runtime stopped answering.", scenario_id
                ) from error
            except PlcError as error:
                raise _Abort(
                    "runtime_error", "The PLC runtime reported an error.", scenario_id
                ) from error
            finally:
                if recorder is not None:
                    await recorder.stop()
            sampler.flush()
            _send_trace(writer, scenario_id, canonical_json(trace))


async def _read_line(reader: asyncio.StreamReader) -> bytes:
    try:
        line = await reader.readline()
    except ValueError:  # longer than the reader's limit
        raise ProtocolError("line too long") from None
    if not line:
        raise EOFError
    return line.rstrip(b"\n")


async def _open_stdin() -> asyncio.StreamReader:
    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader(limit=MAX_INBOUND_LINE + 1)
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    return reader


async def serve(
    reader: asyncio.StreamReader,
    writer: Writer,
    run: Callable[[Job, Writer], Awaitable[None]] = run_job,
) -> int:
    """Read the job, run it, watch for ``stop``; return the process exit status."""
    try:
        first = parse_inbound(await _read_line(reader))
    except (ProtocolError, EOFError) as error:
        log.error("driver.bad_job", error=str(error))
        writer.send(DriverError(code="internal", message="No valid job received.", scenario=None))
        return 1
    if not isinstance(first, Job):
        writer.send(
            DriverError(code="internal", message="The first message must be a job.", scenario=None)
        )
        return 1

    work: asyncio.Task[None] = asyncio.ensure_future(run(first, writer))

    async def watch() -> None:
        with contextlib.suppress(ProtocolError, EOFError):
            while True:
                if isinstance(parse_inbound(await _read_line(reader)), Stop):
                    log.info("driver.stop_requested", run_id=first.run_id)
                    work.cancel()
                    return

    watcher = asyncio.create_task(watch())
    try:
        await work
    except asyncio.CancelledError:
        writer.send(Done())
        return 0
    except _Abort as error:
        log.warning("driver.aborted", run_id=first.run_id, code=error.code, scenario=error.scenario)
        writer.send(DriverError(code=error.code, message=error.message, scenario=error.scenario))
        return 1
    except Exception as error:
        log.exception("driver.failed", run_id=first.run_id, error=type(error).__name__)
        writer.send(
            DriverError(code="internal", message="The sandbox driver failed.", scenario=None)
        )
        return 1
    finally:
        watcher.cancel()
    writer.send(Done())
    return 0


def _configure_logging() -> None:
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(message)s")
    structlog.configure(
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            structlog.processors.JSONRenderer(),
        ],
        logger_factory=structlog.PrintLoggerFactory(sys.stderr),
    )


async def _main() -> int:
    reader = await _open_stdin()
    return await serve(reader, Writer(sys.stdout.buffer))


def main() -> int:
    _configure_logging()
    return asyncio.run(_main())


if __name__ == "__main__":
    raise SystemExit(main())
