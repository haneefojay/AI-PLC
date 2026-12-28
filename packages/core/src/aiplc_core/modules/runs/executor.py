"""The run executor (ADR-0016 section 3, docs/specs/sandbox-protocol.md section 5).

One verification run, start to finish, inside the run worker:

1. **Claim** the run (``queued → compiling``). A run that is not queued (finished, cancelled,
   claimed by another worker or expired) is dropped: the message is acknowledged and nothing
   runs again.
2. **Compile** the stored program version in the compiler container. A compile error ends the
   run ``failed``/``compile_error``.
3. **Simulate** in a sandbox pair: send the job, relay live samples as ``io_sample`` events,
   reassemble each trace, check its size, hash and shape, **re-judge** it from its samples
   (the driver's own verdict is never trusted) and publish the results.
4. **Store** every trace, scenario and assertion result and the final status in one
   transaction. Only then does the handler return, so the message is acknowledged only after
   the final state is committed.

Cancel requests are checked while the run waits on the sandbox; the wall-clock limit is
enforced here; on any failure the run ends ``error`` (never ``passed`` or ``failed``) and the
sandbox is always torn down.
"""

from __future__ import annotations

import asyncio
import contextlib
import time
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from typing import Any, NoReturn, Protocol

from pydantic import BaseModel, ValidationError
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.telemetry import report_failure
from aiplc_core.modules.runs import events
from aiplc_core.modules.runs.events import EventType, Outbox
from aiplc_core.modules.runs.hooks import AgentStopError
from aiplc_core.modules.runs.internals import InternalsCollector, InternalValuesStore, watch_list
from aiplc_core.modules.runs.limits import (
    MAX_TRACE_BYTES,
    MAX_TRACE_SIGNALS,
    SANDBOX_MODBUS_PORT,
    live_chunk_ms,
    sample_every_steps,
)
from aiplc_core.modules.runs.models import (
    OWN_PLANT,
    AssertionResultRow,
    FailureCategory,
    ProgramOrigin,
    Run,
    RunLane,
    RunScenario,
    RunStatus,
    VerificationLevel,
)
from aiplc_core.modules.runs.programs import ProgramService
from aiplc_core.modules.runs.sandbox import RunTls, SandboxError
from aiplc_core.modules.runs.service import RunService
from aiplc_core.modules.runs.traces import TraceStore
from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.diagnostics import Diagnostic
from aiplc_plc.errors import CompileTimeoutError
from aiplc_plc.packaging import deployment_problem
from aiplc_simulator import __version__ as simulator_version
from aiplc_simulator.driver.protocol import (
    MAX_INBOUND_LINE,
    DriverError,
    Internals,
    Job,
    ProtocolError,
    Ready,
    SamplesChunk,
    ScenarioStarted,
    Stop,
    TraceChunk,
    TraceEnd,
    WatchItem,
    dump_line,
    parse_outbound,
)
from aiplc_simulator.engine import signal_header
from aiplc_simulator.evaluation import judge
from aiplc_simulator.loader import Plant, load_plant_document
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.safety import estop_budget_ms
from aiplc_simulator.trace import Trace, canonical_json, canonical_sha256

log = get_logger("aiplc.runs.executor")

COMPILE_TIMEOUT_MESSAGE = (
    "The compiler did not finish in time. Nothing is concluded about the program; try again."
)

STOPPED_AT_FAILURE = "A scenario failed, so the run stops here. The others were not run."

#: What each failure tells the member (never internals; docs/specs/runs.md section 6).
MESSAGES: dict[FailureCategory, str] = {
    FailureCategory.COMPILE_ERROR: "The program does not compile.",
    FailureCategory.ASSERTIONS_FAILED: "At least one assertion or safety rule failed.",
    FailureCategory.CANCELLED: "Cancelled by a member.",
    FailureCategory.TIME_LIMIT: "The run reached its time limit.",
    FailureCategory.SANDBOX_ERROR: (
        "The verification sandbox failed. Nothing is concluded about the program; try again."
    ),
    FailureCategory.RUNTIME_ERROR: (
        "The PLC runtime failed while running the program. Nothing is concluded about it."
    ),
    FailureCategory.PLANT_NOT_POLLED: (
        "The PLC runtime never polled the plant over Modbus, so the program was not verified."
    ),
    FailureCategory.TRACE_INVALID: "A recorded trace failed its integrity checks.",
    FailureCategory.WORKER_LOST: "The run worker stopped responding during the run.",
    FailureCategory.WORKER_SHUTDOWN: "The run worker shut down during the run.",
    FailureCategory.PROVIDER_ERROR: "The model provider could not be reached.",
    FailureCategory.BUDGET_EXHAUSTED: "AI budget exhausted.",
    FailureCategory.AI_PAUSED: "AI calls are paused.",
    FailureCategory.NO_USABLE_PROGRAM: "The model gave no program that could be used.",
    FailureCategory.INTERNAL: "Something went wrong on our side.",
}

#: Faults of the sandbox, not of the program: a benchmark round may simulate again (section 11).
SANDBOX_FAULTS = frozenset(
    {
        FailureCategory.SANDBOX_ERROR,
        FailureCategory.RUNTIME_ERROR,
        FailureCategory.PLANT_NOT_POLLED,
        FailureCategory.TRACE_INVALID,
    }
)
MAX_SIMULATION_RETRIES = 2

DRIVER_ERRORS: dict[str, FailureCategory] = {
    "plant_mismatch": FailureCategory.INTERNAL,
    "runtime_unavailable": FailureCategory.SANDBOX_ERROR,
    "build_failed": FailureCategory.RUNTIME_ERROR,
    "plant_not_polled": FailureCategory.PLANT_NOT_POLLED,
    "runtime_error": FailureCategory.RUNTIME_ERROR,
    "internal": FailureCategory.SANDBOX_ERROR,
}


class Sandbox(Protocol):
    """A running sandbox pair as the executor uses it (``SandboxPair`` provides it)."""

    @property
    def runtime_url(self) -> str: ...

    @property
    def password(self) -> str: ...

    @property
    def tls(self) -> RunTls: ...

    async def send(self, line: bytes) -> None: ...

    async def read_line(self) -> bytes: ...


class SandboxStarter(Protocol):
    async def start(self, run_id: uuid.UUID, *, attempt: int, worker_id: str) -> Sandbox: ...

    async def teardown(self, pair: Any) -> None: ...


Compile = Callable[[str], CompiledProgram | CompileResult]


class RunEnded(Exception):  # noqa: N818 - control flow
    """End the run with this status and category. ``message`` is what the member reads."""

    def __init__(
        self,
        status: RunStatus,
        category: FailureCategory,
        detail: str = "",
        *,
        message: str | None = None,
    ) -> None:
        super().__init__(detail or category.value)
        self.status = status
        self.category = category
        self.detail = detail
        self.message = message or MESSAGES[category]


def _error(category: FailureCategory, detail: str = "", *, message: str | None = None) -> RunEnded:
    return RunEnded(RunStatus.ERROR, category, detail, message=message)


@dataclass
class _Judged:
    """A scenario whose trace passed every check, with the worker's own results."""

    scenario: str
    position: int
    canonical: str
    sha256: str
    trace: Trace
    #: The scenario's ``internal-values.v1`` record, if there is one (display only).
    internals: str | None = None


@dataclass
class _Progress:
    judged: list[_Judged] = field(default_factory=list[_Judged])
    runtime_version: str | None = None
    round_number: int = 0
    #: The live log was told that the simulation of this round began.
    simulating: bool = False


@dataclass(frozen=True)
class _Attempt:
    """A round of an agent run whose program was compiled and, if it compiles, simulated."""

    number: int
    program_id: uuid.UUID
    sha256: str
    compile: dict[str, Any]
    failures: int
    progress: _Progress

    @property
    def score(self) -> int:
        return self.failures if self.compile["ok"] else 10**9


@dataclass(frozen=True)
class ExecutorConfig:
    worker_id: str
    worker_version: str
    runtime_image: str
    sandbox_image: str
    heartbeat_seconds: float = 15.0
    cancel_poll_seconds: float = 2.0
    shutdown_grace_seconds: float = 20.0
    #: The driver's Modbus port inside the sandbox (loopback; tests pick a free one).
    modbus_port: int = SANDBOX_MODBUS_PORT


def _compile_record(
    diagnostics: Sequence[Diagnostic], ok: bool, problem: str | None
) -> dict[str, Any]:
    """The stored compile result; ``problem`` is what stopped a program that did compile."""
    found = [*diagnostics, *([Diagnostic(severity="error", message=problem)] if problem else [])]
    return {
        "ok": ok and problem is None,
        "diagnostics": [d.model_dump(mode="json") for d in found],
    }


def _written(items: Sequence[BaseModel]) -> list[dict[str, Any]]:
    return [item.model_dump(mode="json", exclude_none=True) for item in items]


class RunExecutor:
    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession],
        redis: Redis,
        runs: RunService,
        programs: ProgramService,
        traces: TraceStore,
        internals: InternalValuesStore,
        plants: PlantRegistry,
        compile_program: Compile,
        sandboxes: SandboxStarter,
        config: ExecutorConfig,
        sandbox_image_ref: Callable[[], Awaitable[str]] | None = None,
    ) -> None:
        self._sessions = session_factory
        self._redis = redis
        self._runs = runs
        self._programs = programs
        self._traces = traces
        self._internals = internals
        self._plants = plants
        self._compile = compile_program
        self._sandboxes = sandboxes
        self._config = config
        self._sandbox_image_ref = sandbox_image_ref
        self._resolved_sandbox_image: str | None = None
        #: The run this executor is working on (the shutdown hook reads it).
        self.current_run: uuid.UUID | None = None
        self._pair: Any = None

    # --- transactions -------------------------------------------------------------------------

    async def _tx[T](self, work: Callable[[AsyncSession, Outbox], Awaitable[T]]) -> T:
        outbox = Outbox()
        async with self._sessions() as db:
            result = await work(db, outbox)
            await db.commit()
        await outbox.publish(self._redis)
        return result

    async def _emit(self, run_id: uuid.UUID, *items: tuple[EventType, dict[str, Any]]) -> None:
        async def work(db: AsyncSession, outbox: Outbox) -> None:
            await events.append(db, outbox, run_id, items)

        await self._tx(work)

    async def _log(self, run_id: uuid.UUID, message: str, level: str = "info") -> None:
        await self._emit(run_id, (EventType.LOG, {"level": level, "message": message}))

    # --- entry --------------------------------------------------------------------------------

    async def execute(self, run_id: uuid.UUID) -> None:
        worker = self._config.worker_id
        run = await self._tx(
            lambda db, outbox: self._runs.claim(db, outbox, run_id, worker_id=worker)
        )
        if run is None:
            log.info("run.dropped", run_id=str(run_id), reason="not_queued")
            return
        self.current_run = run_id
        log.info("run.claimed", run_id=str(run_id), attempt=run.attempt)
        heartbeat = asyncio.create_task(self._heartbeat(run_id))
        progress = _Progress()
        pair: Any = None
        try:
            async with asyncio.timeout(run.time_limit_seconds):
                if run.mode == "agent":
                    await self._agent(run)
                else:
                    pair = await self._execute(run, progress)
        except TimeoutError:
            await self._end(
                run, progress, RunEnded(RunStatus.TIMED_OUT, FailureCategory.TIME_LIMIT)
            )
        except RunEnded as ended:
            await self._end(run, progress, ended)
        except asyncio.CancelledError:
            # The worker is shutting down (SIGTERM past the grace period).
            with contextlib.suppress(BaseException):
                await asyncio.shield(
                    self._end(run, progress, _error(FailureCategory.WORKER_SHUTDOWN))
                )
            raise
        except Exception as exc:
            report_failure("run.unhandled", exc)
            log.exception("run.failed", run_id=str(run_id))
            await self._end(run, progress, _error(FailureCategory.INTERNAL))
        finally:
            heartbeat.cancel()
            with contextlib.suppress(BaseException):
                await heartbeat
            await asyncio.shield(self._teardown(pair))
            self.current_run = None
            self._pair = None

    async def abort_current(self) -> None:
        """Shutdown hook: end the current run ``error``/``worker_shutdown`` and tear down."""
        run_id, pair = self.current_run, self._pair
        if run_id is None:
            return
        log.warning("run.aborted_on_shutdown", run_id=str(run_id))
        worker = self._config.worker_id

        async def work(db: AsyncSession, outbox: Outbox) -> bool:
            return await self._runs.finish(
                db,
                outbox,
                run_id,
                RunStatus.ERROR,
                FailureCategory.WORKER_SHUTDOWN,
                message=MESSAGES[FailureCategory.WORKER_SHUTDOWN],
                worker_id=worker,
            )

        try:
            await self._tx(work)
        finally:
            await self._teardown(pair)

    async def _teardown(self, pair: Any) -> None:
        if pair is not None:
            await self._sandboxes.teardown(pair)

    async def _heartbeat(self, run_id: uuid.UUID) -> None:
        while True:
            await asyncio.sleep(self._config.heartbeat_seconds)
            try:
                async with self._sessions() as db:
                    await self._runs.heartbeat(db, run_id, worker_id=self._config.worker_id)
                    await db.commit()
            except Exception as exc:  # a missed beat is tolerated; the next one retries
                log.warning("run.heartbeat_failed", run_id=str(run_id), error=type(exc).__name__)

    # --- the run ------------------------------------------------------------------------------

    def _plant(self, run: Run) -> Plant:
        if run.verification_level in OWN_PLANT:
            return load_plant_document(run.plan["bench"])
        return self._plants.get(run.plant_id)

    async def _agent(self, run: Run) -> None:
        agent = self._runs.agent
        user = run.created_by_user_id
        if agent is None or user is None:
            raise _error(FailureCategory.INTERNAL)
        plant = self._plant(run)
        if plant.version != run.plant_version:
            raise _error(FailureCategory.INTERNAL)
        worker = self._config.worker_id
        feedback: dict[str, Any] = {}
        best: _Attempt | None = None
        for number in range(1, 6):
            await self._raise_if_cancelled(run.id)
            await self._emit(run.id, (EventType.ROUND_STARTED, {"round": number}))

            async def activity(kind: EventType, name: str, n: int = number) -> None:
                await self._emit(run.id, (kind, {"round": n, "tool": name}))

            await activity(EventType.TOOL_CALL, "get_scenario")
            await activity(EventType.TOOL_RESULT, "get_scenario")
            await activity(EventType.TOOL_CALL, "render_ladder")
            try:
                written = await agent.generate(run, number, feedback)
            except AgentStopError as exc:
                await self._raise_if_cancelled(run.id)
                category = FailureCategory(str(exc))
                if category is FailureCategory.NO_USABLE_PROGRAM and best is not None:
                    # The verified attempts still count: the run ends with the best of them.
                    await self._conclude(run, plant, best, best.number, "no_usable_answer")
                    return
                raise _error(category) from None
            await activity(EventType.TOOL_RESULT, "render_ladder")
            await self._raise_if_cancelled(run.id)
            progress = _Progress(round_number=number)
            async with self._sessions.begin() as db:
                version, _ = await self._programs.save(
                    db,
                    run.organization_id,
                    run.project_id,
                    ladder=written.ladder,
                    label="Draft — requires engineer review",
                    created_by=user,
                    origin=ProgramOrigin.AGENT,
                    scripted=run.scripted,
                )
                run.program_id = version.id
                run.program_sha256 = version.sha256
                await agent.record(db, run, number, version.id, written.explanation)
                await self._runs.update_progress(
                    db,
                    run.id,
                    worker_id=worker,
                    program_id=version.id,
                    program_sha256=version.sha256,
                    scenarios_done=0,
                    compile_result=None,
                    provenance={**run.provenance, "program_sha256": version.sha256},
                )
            await self._emit(
                run.id,
                (EventType.PROGRAM_UPDATED, {"round": number, "program_id": str(version.id)}),
            )

            await activity(EventType.TOOL_CALL, "compile_program")
            try:
                pair = await self._round(run, progress)
            except RunEnded as exc:
                if exc.category != FailureCategory.COMPILE_ERROR:
                    raise
                ended = "run_simulation" if progress.simulating else "compile_program"
                await activity(EventType.TOOL_RESULT, ended)
            else:
                await asyncio.shield(self._teardown(pair))
                self._pair = None
                await activity(EventType.TOOL_RESULT, "run_simulation")
                await activity(EventType.TOOL_CALL, "check_assertions")
                await activity(EventType.TOOL_RESULT, "check_assertions")
            await self._raise_if_cancelled(run.id)
            failures = [
                {
                    "scenario": j.scenario,
                    "id": r.id,
                    "text": r.text,
                    "failures": [f.model_dump(mode="json") for f in r.failures[:3]],
                }
                for j in progress.judged
                for r in j.trace.assertions
                if r.status == "failed"
            ]
            async with self._sessions.begin() as db:
                current = await self._runs.get_any(db, run.id)
                if not current or not current.compile_result:
                    raise _error(FailureCategory.INTERNAL)
                record = current.compile_result
                # The next round starts from it. A run that ends at its time limit keeps it too: its
                # finished rounds may still be scored.
                run.provenance = dict(current.provenance)
                if progress.runtime_version is not None:
                    run.provenance = {
                        **run.provenance,
                        "runtime": self._runtime_identity(progress),
                    }
                    await self._runs.update_progress(
                        db, run.id, worker_id=worker, provenance=run.provenance
                    )
                result = {"compile": record, "failures": failures}
                selected = await agent.evaluate(db, run, number, result)
            attempt = _Attempt(number, version.id, version.sha256, record, len(failures), progress)
            if best is None or attempt.score < best.score:
                best = attempt
            if selected is None:
                feedback = {
                    "ladder": {
                        "variables": _written(written.ladder.variables),
                        "times": _written(written.ladder.times),
                        "rungs": _written(written.ladder.rungs),
                    },
                    "compile": self._by_rung(record, version.ladder_source_map or []),
                    "failures": failures,
                    "evidence": self._failure_windows(progress),
                }
                if record["ok"]:
                    await self._move(run.id, RunStatus.COMPILING)
                continue
            await self._conclude(
                run,
                plant,
                best,
                selected,
                "round_cap" if best.score else "passed",
                simulating=bool(record["ok"]),
            )
            return
        raise _error(FailureCategory.INTERNAL)

    async def _round(self, run: Run, progress: _Progress) -> Any:
        """Compile and simulate this round's program. In a benchmark a sandbox fault, which says
        nothing about the program, may be tried again (docs/specs/runs.md section 11)."""
        retries = 0
        while True:
            try:
                return await self._execute(run, progress)
            except RunEnded as ended:
                benchmark = run.verification_level == VerificationLevel.BENCHMARK_TASK
                if (
                    not benchmark
                    or ended.category not in SANDBOX_FAULTS
                    or retries == MAX_SIMULATION_RETRIES
                ):
                    raise
                retries += 1
                log.warning(
                    "run.simulation_retried",
                    run_id=str(run.id),
                    category=ended.category.value,
                    detail=ended.detail[:300],
                )
                self._pair = None
                progress.judged.clear()
                progress.simulating = False
                await self._count_retry(run)
                await self._move(run.id, RunStatus.COMPILING)

    async def _count_retry(self, run: Run) -> None:
        async with self._sessions.begin() as db:
            current = await self._runs.get_any(db, run.id)
            provenance = dict(current.provenance) if current else {}
            provenance["simulation_retries"] = provenance.get("simulation_retries", 0) + 1
            run.provenance = provenance  # the next round starts from it
            await self._runs.update_progress(
                db,
                run.id,
                worker_id=self._config.worker_id,
                provenance=provenance,
                scenarios_done=0,
                current_scenario=None,
            )

    async def _conclude(
        self,
        run: Run,
        plant: Plant,
        best: _Attempt,
        selected: int,
        reason: str,
        *,
        simulating: bool = False,
    ) -> None:
        """End an agent run with one of its verified attempts.

        ``simulating`` is whether the run is in that status now; otherwise it is ``compiling``.
        """
        if best.compile["ok"] and not simulating:
            await self._move(run.id, RunStatus.SIMULATING)
        async with self._sessions.begin() as db:
            current = await self._runs.get_any(db, run.id)
            if current is None:
                raise _error(FailureCategory.INTERNAL)
            await self._runs.update_progress(
                db,
                run.id,
                worker_id=self._config.worker_id,
                program_id=best.program_id,
                program_sha256=best.sha256,
                compile_result=best.compile,
                provenance={
                    **current.provenance,
                    "program_sha256": best.sha256,
                    "selected_round": selected,
                    "stop_reason": reason,
                },
                scenarios_done=len(best.progress.judged),
            )
        if not best.compile["ok"]:
            raise RunEnded(RunStatus.FAILED, FailureCategory.COMPILE_ERROR)
        await self._store(run, plant, best.progress)

    @staticmethod
    def _by_rung(record: dict[str, Any], source_map: list[dict[str, Any]]) -> dict[str, Any]:
        """The compile result with each diagnostic's rung, which is what the agent can change."""

        def rung(line: int | None) -> str | None:
            for lines in source_map:
                if line is not None and lines["start_line"] <= line <= lines["end_line"]:
                    return str(lines["rung"])
            return None

        found = [{**d, "rung": rung(d["line"])} for d in record["diagnostics"]]
        return {**record, "diagnostics": found}

    @staticmethod
    def _failure_windows(progress: _Progress) -> list[dict[str, Any]]:
        """A bounded slice of samples around each first failure, never raw trace archives."""
        windows: list[dict[str, Any]] = []
        for judged in progress.judged:
            trace = judged.trace
            for result in trace.assertions:
                if not result.failures:
                    continue
                start = max(0, result.failures[0].start_ms // trace.step_ms - 2)
                windows.append(
                    {
                        "id": result.id,
                        "scenario": judged.scenario,
                        "t_ms": trace.t_ms[start : start + 6],
                        "values": {s.name: s.values[start : start + 6] for s in trace.signals[:24]},
                    }
                )
                if len(windows) == 4:
                    return windows
        return windows

    async def _move(self, run_id: uuid.UUID, status: RunStatus) -> None:
        if not await self._tx(
            lambda db, outbox: self._runs.advance(
                db, outbox, run_id, status, worker_id=self._config.worker_id
            )
        ):
            await self._raise_if_cancelled(run_id)
            raise _error(FailureCategory.INTERNAL)

    async def _execute(self, run: Run, progress: _Progress) -> Any:
        round_number = progress.round_number
        if run.program_id is None:
            raise _error(FailureCategory.INTERNAL)
        worker = self._config.worker_id
        async with self._sessions() as db:
            program = await self._programs.get_any(db, run.program_id)
            source, ladder = program.source, program.ladder_model
        plant = self._plant(run)
        if plant.version != run.plant_version or plant.document is None:
            raise _error(FailureCategory.INTERNAL, "the plant changed since the run was created")

        compiled = await self._compile_step(run, source)
        if round_number:
            progress.simulating = True
            await self._emit(
                run.id,
                (EventType.TOOL_RESULT, {"round": round_number, "tool": "compile_program"}),
                (EventType.TOOL_CALL, {"round": round_number, "tool": "run_simulation"}),
            )
        await self._raise_if_cancelled(run.id)

        if not await self._tx(
            lambda db, outbox: self._runs.advance(
                db, outbox, run.id, RunStatus.SIMULATING, worker_id=worker
            )
        ):
            await self._raise_if_cancelled(run.id)
            raise _error(FailureCategory.INTERNAL, "the run left compiling unexpectedly")

        started = time.monotonic()
        try:
            pair = await self._sandboxes.start(run.id, attempt=run.attempt, worker_id=worker)
        except SandboxError as exc:
            raise _error(FailureCategory.SANDBOX_ERROR, str(exc)) from exc
        self._pair = pair
        try:
            await self._log(run.id, f"Sandbox ready in {time.monotonic() - started:.1f} s.")
            watch = self._watch(run, ladder, compiled)
            await self._simulate(run, plant, source, compiled, pair, progress, watch)
        except BaseException:
            # Hand the pair to the caller's ``finally`` through the exception path.
            await asyncio.shield(self._teardown(pair))
            raise
        if not round_number:
            await self._store(run, plant, progress)
        return pair

    async def _compile_step(self, run: Run, source: str) -> CompiledProgram:
        started = time.monotonic()
        try:
            result = await asyncio.to_thread(self._compile, source)
        except CompileTimeoutError as exc:
            log.warning("run.compile_timeout", run_id=str(run.id))
            raise _error(
                FailureCategory.INTERNAL,
                f"compiler: {type(exc).__name__}",
                message=COMPILE_TIMEOUT_MESSAGE,
            ) from exc
        except Exception as exc:
            log.exception("run.compile_failed", run_id=str(run.id))
            raise _error(FailureCategory.INTERNAL, f"compiler: {type(exc).__name__}") from exc
        compile_result = result.result if isinstance(result, CompiledProgram) else result
        # The compiler accepts a program without the configuration that the runtime needs.
        problem = deployment_problem(result.files) if isinstance(result, CompiledProgram) else None
        record = _compile_record(compile_result.diagnostics, compile_result.ok, problem)
        compiler = {
            "name": compile_result.compiler.name,
            "version": compile_result.compiler.version,
        }
        worker = self._config.worker_id

        async def save(db: AsyncSession, outbox: Outbox) -> None:
            current = await self._runs.get_any(db, run.id)
            provenance = dict(current.provenance) if current else {}
            provenance["compiler"] = compiler
            await self._runs.update_progress(
                db, run.id, worker_id=worker, compile_result=record, provenance=provenance
            )

        await self._tx(save)
        seconds = time.monotonic() - started
        if not isinstance(result, CompiledProgram) or problem:
            await self._log(run.id, f"The program does not compile ({compiler['name']}).", "error")
            raise RunEnded(RunStatus.FAILED, FailureCategory.COMPILE_ERROR)
        await self._log(
            run.id, f"Compiled with {compiler['name']} {compiler['version']} in {seconds:.1f} s."
        )
        return result

    async def _build_refused(
        self, run: Run, compiled: CompiledProgram, problem: str, progress: _Progress
    ) -> NoReturn:
        """The PLC compiler took the program and the runtime's build did not: the program is at
        fault, as with any other compile error (docs/specs/runs.md section 3)."""
        text = "".join(c for c in problem if c.isprintable())[:500]
        record = _compile_record(
            compiled.result.diagnostics, True, f"The PLC runtime cannot build this program: {text}"
        )
        async with self._sessions.begin() as db:
            await self._runs.update_progress(
                db, run.id, worker_id=self._config.worker_id, compile_result=record
            )
        await self._log(run.id, "The PLC runtime cannot build the program.", "error")
        if progress.round_number:
            await self._move(run.id, RunStatus.COMPILING)  # where a round's compile error ends
        raise RunEnded(RunStatus.FAILED, FailureCategory.COMPILE_ERROR)

    async def _raise_if_cancelled(self, run_id: uuid.UUID) -> None:
        async with self._sessions() as db:
            if await self._runs.cancel_requested(db, run_id):
                raise RunEnded(RunStatus.CANCELLED, FailureCategory.CANCELLED)

    @staticmethod
    def _watch(
        run: Run, ladder: dict[str, Any] | None, compiled: CompiledProgram
    ) -> list[WatchItem]:
        """What to record for the ladder view. A problem here records nothing (ADR-0019)."""
        try:
            return watch_list(ladder, compiled.files)
        except Exception:
            log.exception("run.watch_list_failed", run_id=str(run.id))
            return []

    def _job(
        self,
        run: Run,
        plant: Plant,
        source: str,
        compiled: CompiledProgram,
        pair: Sandbox,
        watch: list[WatchItem],
    ) -> Job:
        identity = compiled.result.compiler
        return Job.model_validate(
            {
                "run_id": str(run.id),
                "plant": plant.document,
                "plant_version": plant.version,
                "scenarios": [s["id"] for s in run.plan["scenarios"]],
                "seed": run.seed,
                "program": {
                    "source": source,
                    "sha256": run.program_sha256,
                    "compiler": {"name": identity.name, "version": identity.version},
                    "files": compiled.files,
                },
                "runtime": {
                    "url": pair.runtime_url,
                    "username": "run-admin",
                    "password": pair.password,
                    "ca_pem": pair.tls.cert_pem,
                    "image": self._config.runtime_image,
                },
                "modbus_port": self._config.modbus_port,
                "live": {
                    "sample_every_steps": sample_every_steps(plant),
                    "chunk_ms": live_chunk_ms(plant),
                },
                "watch": watch,
            }
        )

    async def _simulate(
        self,
        run: Run,
        plant: Plant,
        source: str,
        compiled: CompiledProgram,
        pair: Sandbox,
        progress: _Progress,
        watch: list[WatchItem],
    ) -> None:
        try:
            await pair.send(
                dump_line(
                    self._job(run, plant, source, compiled, pair, watch), limit=MAX_INBOUND_LINE
                )
            )
        except (ProtocolError, SandboxError, OSError) as exc:
            raise _error(FailureCategory.SANDBOX_ERROR, f"job: {exc}") from exc

        reader = asyncio.create_task(self._read_driver(run, plant, compiled, pair, progress, watch))
        cancel_watch = asyncio.create_task(self._watch_cancel(run.id))
        try:
            done, _ = await asyncio.wait(
                {reader, cancel_watch}, return_when=asyncio.FIRST_COMPLETED
            )
            if cancel_watch in done and not reader.done():
                # A member cancelled: ask the driver to stop, then end the run cancelled.
                with contextlib.suppress(Exception):
                    await pair.send(dump_line(Stop(), limit=MAX_INBOUND_LINE))
                with contextlib.suppress(BaseException):
                    await asyncio.wait_for(asyncio.shield(reader), 10)
                raise RunEnded(RunStatus.CANCELLED, FailureCategory.CANCELLED)
            reader.result()  # re-raises the reader's RunEnded
        finally:
            for task in (reader, cancel_watch):
                task.cancel()
            for task in (reader, cancel_watch):
                with contextlib.suppress(BaseException):
                    await task

    async def _watch_cancel(self, run_id: uuid.UUID) -> None:
        while True:
            await asyncio.sleep(self._config.cancel_poll_seconds)
            async with self._sessions() as db:
                if await self._runs.cancel_requested(db, run_id):
                    return

    async def _read_driver(
        self,
        run: Run,
        plant: Plant,
        compiled: CompiledProgram,
        pair: Sandbox,
        progress: _Progress,
        watch: list[WatchItem],
    ) -> None:
        step_ms = plant.spec.timing.step_ms
        live_every_ms = sample_every_steps(plant) * step_ms
        internals: InternalsCollector | None = None
        expected = [s["id"] for s in run.plan["scenarios"]]
        worker = self._config.worker_id
        chunks: list[str] = []
        received = 0
        current: str | None = None
        while True:
            try:
                line = await pair.read_line()
            except SandboxError as exc:
                raise _error(FailureCategory.TRACE_INVALID, str(exc)) from exc
            if not line:
                raise _error(FailureCategory.SANDBOX_ERROR, "the driver stopped without finishing")
            try:
                message = parse_outbound(line)
            except ProtocolError as exc:
                raise _error(FailureCategory.TRACE_INVALID, f"protocol: {exc}") from exc

            if isinstance(message, Ready):
                progress.runtime_version = message.runtime_version
                await self._log(run.id, f"PLC runtime {message.runtime_version} is ready.")
            elif isinstance(message, ScenarioStarted):
                index = len(progress.judged)
                if index >= len(expected) or message.scenario != expected[index] or current:
                    raise _error(FailureCategory.TRACE_INVALID, "scenario out of order")
                current, chunks, received = message.scenario, [], 0
                internals = InternalsCollector(watch, current, step_ms=step_ms) if watch else None
                # The live header comes from the trusted engine, the same one that writes the
                # stored trace (run-events.md section 4); the driver's list must agree with it.
                header = signal_header(plant, message.scenario)
                announced = [(s.name, s.kind, s.type) for s in message.signals]
                if announced != [(h["name"], h["kind"], h["type"]) for h in header]:
                    raise _error(FailureCategory.TRACE_INVALID, "signals do not match the plant")

                async def started(
                    db: AsyncSession,
                    outbox: Outbox,
                    m: ScenarioStarted = message,
                    signals: list[dict[str, object]] = header,
                ) -> None:
                    await self._runs.update_progress(
                        db,
                        run.id,
                        worker_id=worker,
                        current_scenario=m.scenario,
                        scenario_started_at=utcnow(),
                    )
                    data = m.model_dump(mode="json", exclude={"v", "type"})
                    data["signals"] = signals
                    await events.append(db, outbox, run.id, [(EventType.SCENARIO_STARTED, data)])

                await self._tx(started)
                if progress.round_number:
                    for _ in plant.spec.scenario(message.scenario).faults:
                        await self._emit(
                            run.id,
                            (
                                EventType.TOOL_CALL,
                                {"round": progress.round_number, "tool": "inject_fault"},
                            ),
                        )
            elif isinstance(message, SamplesChunk):
                if message.scenario != current:
                    raise _error(FailureCategory.TRACE_INVALID, "samples for another scenario")
                data = message.model_dump(mode="json", exclude={"v", "type"})
                await self._emit(run.id, (EventType.IO_SAMPLE, data))
            elif isinstance(message, Internals):
                shown = internals and internals.add(message, live_every_ms=live_every_ms)
                if shown:
                    await self._emit(run.id, (EventType.INTERNAL_SAMPLE, shown))
            elif isinstance(message, TraceChunk):
                if message.scenario != current or message.index != len(chunks):
                    raise _error(FailureCategory.TRACE_INVALID, "trace chunk out of order")
                received += len(message.data.encode("utf-8"))
                if received > MAX_TRACE_BYTES:
                    raise _error(FailureCategory.TRACE_INVALID, "trace larger than the bound")
                chunks.append(message.data)
            elif isinstance(message, TraceEnd):
                if message.scenario != current or message.chunks != len(chunks):
                    raise _error(FailureCategory.TRACE_INVALID, "trace end does not match")
                judged = self._check_trace(
                    run, plant, message, "".join(chunks), len(progress.judged)
                )
                judged.internals = internals.text() if internals else None
                if progress.round_number:
                    # Only acknowledge the scheduled faults after checking the trace.
                    for _ in judged.trace.faults:
                        await self._emit(
                            run.id,
                            (
                                EventType.TOOL_RESULT,
                                {"round": progress.round_number, "tool": "inject_fault"},
                            ),
                        )
                progress.judged.append(judged)
                current, chunks = None, []
                await self._publish_results(run, judged)
                if run.lane == RunLane.LONG and judged.trace.outcome != "passed":
                    # A long run ends at its first failure (section 12).
                    with contextlib.suppress(Exception):
                        await pair.send(dump_line(Stop(), limit=MAX_INBOUND_LINE))
                    if len(progress.judged) < len(expected):
                        await self._log(run.id, STOPPED_AT_FAILURE)
                    return
            elif isinstance(message, DriverError) and message.code == "build_refused":
                await self._build_refused(run, compiled, message.message, progress)
            elif isinstance(message, DriverError):
                category = DRIVER_ERRORS.get(message.code, FailureCategory.SANDBOX_ERROR)
                raise _error(category, f"driver: {message.code}")
            else:  # Done
                if current is not None or len(progress.judged) != len(expected):
                    raise _error(FailureCategory.SANDBOX_ERROR, "the driver finished early")
                return

    def _check_trace(
        self, run: Run, plant: Plant, end: TraceEnd, text: str, position: int
    ) -> _Judged:
        raw = text.encode("utf-8")
        if len(raw) != end.bytes or canonical_sha256(text) != end.sha256:
            raise _error(FailureCategory.TRACE_INVALID, "trace size or hash mismatch")
        try:
            trace = Trace.model_validate_json(raw)
        except ValidationError as exc:
            raise _error(FailureCategory.TRACE_INVALID, "trace is not trace.v1") from exc
        if canonical_json(trace) != text:
            raise _error(FailureCategory.TRACE_INVALID, "trace is not canonical JSON")
        scenario = plant.spec.scenario(end.scenario)
        if (
            trace.scenario != end.scenario
            or trace.plant.id != plant.id
            or trace.plant.version != run.plant_version
            or trace.provenance.plant_version != run.plant_version
            or trace.provenance.program_sha256 != run.program_sha256
            or trace.provenance.seed != run.seed
            or tuple(trace.faults) != tuple(scenario.faults)
            or trace.step_ms != plant.spec.timing.step_ms
        ):
            raise _error(FailureCategory.TRACE_INVALID, "trace does not match the run")
        if len(trace.t_ms) > plant.max_samples or len(trace.signals) > MAX_TRACE_SIGNALS:
            raise _error(FailureCategory.TRACE_INVALID, "trace larger than the bound")
        if any(len(signal.values) != len(trace.t_ms) for signal in trace.signals):
            raise _error(FailureCategory.TRACE_INVALID, "trace columns differ in length")
        # Re-judge from the samples: the worker's verdict, not the driver's.
        results = judge(plant, end.scenario, trace.samples())
        outcome = "passed" if all(r.status == "passed" for r in results) else "failed"
        if results != trace.assertions or outcome != trace.outcome:
            raise _error(FailureCategory.TRACE_INVALID, "trace results disagree with the worker")
        return _Judged(end.scenario, position, text, end.sha256, trace)

    async def _publish_results(self, run: Run, judged: _Judged) -> None:
        items: list[tuple[EventType, dict[str, Any]]] = [
            (
                EventType.ASSERTION_RESULT,
                {
                    "scenario": judged.scenario,
                    **result.model_dump(
                        mode="json", include={"id", "fixed", "status", "checks", "failures"}
                    ),
                },
            )
            for result in judged.trace.assertions
        ]
        items.append(
            (
                EventType.SCENARIO_FINISHED,
                {"scenario": judged.scenario, "outcome": judged.trace.outcome},
            )
        )
        worker = self._config.worker_id

        async def work(db: AsyncSession, outbox: Outbox) -> None:
            await self._runs.update_progress(
                db,
                run.id,
                worker_id=worker,
                scenarios_done=judged.position + 1,
                current_scenario=None,
                scenario_started_at=None,
            )
            await events.append(db, outbox, run.id, items)

        await self._tx(work)

    # --- storing ------------------------------------------------------------------------------

    async def _add_results(self, db: AsyncSession, run: Run, progress: _Progress) -> None:
        """Insert scenarios, then their traces and assertion results (foreign key order)."""
        rows: list[tuple[_Judged, RunScenario]] = []
        for judged in progress.judged:
            trace = judged.trace
            planned = run.plan["scenarios"][judged.position]
            row = RunScenario(
                id=uuid.uuid4(),
                run_id=run.id,
                organization_id=run.organization_id,
                position=judged.position,
                scenario_id=judged.scenario,
                description=planned["description"],
                faults=list(trace.faults),
                outcome=trace.outcome,
                trace_sha256=judged.sha256,
                assertions_checked=len(trace.assertions),
                assertions_failed=sum(1 for r in trace.assertions if r.status == "failed"),
                duration_ms=trace.duration_ms,
            )
            db.add(row)
            rows.append((judged, row))
        await db.flush()
        for judged, row in rows:
            self._traces.save(
                db,
                run_id=run.id,
                organization_id=run.organization_id,
                scenario_id=judged.scenario,
                canonical_text=judged.canonical,
            )
            if judged.internals is not None:
                await self._internals.save(
                    db,
                    run_id=run.id,
                    organization_id=run.organization_id,
                    scenario_id=judged.scenario,
                    text=judged.internals,
                )
            for position, result in enumerate(judged.trace.assertions):
                db.add(
                    AssertionResultRow(
                        run_id=run.id,
                        run_scenario_id=row.id,
                        position=position,
                        assertion_id=result.id,
                        fixed=result.fixed,
                        text=result.text,
                        expression=result.expression,
                        status=result.status,
                        checks=result.checks,
                        failures=[f.model_dump(mode="json") for f in result.failures],
                    )
                )

    async def _provenance(
        self, db: AsyncSession, run: Run, plant: Plant, progress: _Progress
    ) -> dict[str, Any]:
        current = await self._runs.get_any(db, run.id)
        provenance = dict(current.provenance) if current else dict(run.provenance)
        if self._resolved_sandbox_image is None:
            ref = self._sandbox_image_ref
            self._resolved_sandbox_image = (await ref()) if ref else self._config.sandbox_image
        timing = plant.spec.timing
        provenance.update(
            {
                "simulator_version": simulator_version,
                "sandbox_image": self._resolved_sandbox_image,
                "worker_version": self._config.worker_version,
                "timing": {
                    "step_ms": timing.step_ms,
                    "scan_ms": timing.scan_ms,
                    "poll_ms": timing.poll_ms,
                    "estop_budget_ms": estop_budget_ms(timing),
                },
            }
        )
        if progress.runtime_version is not None:
            provenance["runtime"] = self._runtime_identity(progress)
        return provenance

    def _runtime_identity(self, progress: _Progress) -> dict[str, Any]:
        return {"version": progress.runtime_version, "image": self._config.runtime_image}

    async def _store(self, run: Run, plant: Plant, progress: _Progress) -> None:
        worker = self._config.worker_id
        await self._raise_if_cancelled(run.id)
        if not await self._tx(
            lambda db, outbox: self._runs.advance(
                db, outbox, run.id, RunStatus.EVALUATING, worker_id=worker
            )
        ):
            await self._raise_if_cancelled(run.id)
            raise _error(FailureCategory.INTERNAL, "the run left simulating unexpectedly")
        passed = len(progress.judged) == run.scenarios_total and all(
            j.trace.outcome == "passed" for j in progress.judged
        )
        status = RunStatus.PASSED if passed else RunStatus.FAILED
        category = None if passed else FailureCategory.ASSERTIONS_FAILED

        async def work(db: AsyncSession, outbox: Outbox) -> None:
            await self._add_results(db, run, progress)
            await db.flush()
            ok = await self._runs.finish(
                db,
                outbox,
                run.id,
                status,
                category,
                message=None if passed else MESSAGES[FailureCategory.ASSERTIONS_FAILED],
                only_from=(RunStatus.EVALUATING,),
                worker_id=worker,
                values={"provenance": await self._provenance(db, run, plant, progress)},
            )
            if not ok:
                raise _error(FailureCategory.INTERNAL, "the run finished elsewhere")

        await self._tx(work)
        log.info("run.finished", run_id=str(run.id), status=status.value)

    async def _end(self, run: Run, progress: _Progress, ended: RunEnded) -> None:
        """End the run other than by a full evaluation; keeps the scenarios that were judged."""
        worker = self._config.worker_id
        log.info(
            "run.ended",
            run_id=str(run.id),
            status=ended.status.value,
            category=ended.category.value,
            detail=ended.detail[:300],
        )
        plant = self._plant(run)

        async def work(db: AsyncSession, outbox: Outbox) -> bool:
            if ended.status is not RunStatus.FAILED:
                await self._add_results(db, run, progress)
                await db.flush()
            return await self._runs.finish(
                db,
                outbox,
                run.id,
                ended.status,
                ended.category,
                message=ended.message,
                worker_id=worker,
                values={"provenance": await self._provenance(db, run, plant, progress)},
            )

        try:
            if not await self._tx(work):
                log.info("run.already_finished", run_id=str(run.id))
        except Exception:
            # Storing partial results failed (for example a trace the database refused): end
            # the run without them rather than leave it running.
            log.exception("run.end_with_results_failed", run_id=str(run.id))

            async def bare(db: AsyncSession, outbox: Outbox) -> bool:
                return await self._runs.finish(
                    db, outbox, run.id, ended.status, ended.category,
                    message=ended.message, worker_id=worker,
                )  # fmt: skip

            await self._tx(bare)
