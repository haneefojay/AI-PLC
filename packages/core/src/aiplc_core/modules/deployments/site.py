"""The site worker: the only code that talks to the runtime at the rig (ADR-0021).

It reads what to do from the database, twice a second, and does one thing at a time: first a stop,
then an approved deployment, then clearing a stopped program from the runtime. While it deploys, it
goes on looking for a stop. A second task stores the target's status every 5 seconds.

Spec: docs/specs/deploy-protocol.md sections 3, 5 and 6.
"""

from __future__ import annotations

import asyncio
import hashlib
import time
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession, async_sessionmaker

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules import audit
from aiplc_core.modules.deployments.audit import DeploymentAudit
from aiplc_core.modules.deployments.compatibility import problems
from aiplc_core.modules.deployments.models import (
    FINAL,
    Deployment,
    DeploymentFailure,
    DeploymentStatus,
    StopReason,
    Target,
    TargetState,
    TargetVersion,
)
from aiplc_core.modules.deployments.service import DeploymentService, facts
from aiplc_core.modules.runs import RunsModule
from aiplc_ladder import outline
from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.debug import WatchedVariable, watched_variables
from aiplc_plc.errors import (
    PlcError,
    ProgramNotDeployableError,
    RuntimeBuildError,
    RuntimeCommandError,
    RuntimeUnavailableError,
    RuntimeUploadError,
)
from aiplc_plc.packaging import ProgramPackager
from aiplc_plc.runtime import BuildResult, RuntimeState, RuntimeStatus
from aiplc_simulator.link import board_device
from aiplc_simulator.loader import Plant
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.target import TargetProfile, load_target_profile

log = get_logger("aiplc.site")

POLL_SECONDS = 0.5
STATUS_SECONDS = 5.0
RECONNECT_SECONDS = 2.0
STOP_TIMEOUT_SECONDS = 10.0
START_TIMEOUT_SECONDS = 10.0
#: How often a request without an answer is looked at.
EXPIRE_SECONDS = 30.0

#: Loaded after a stop: no inputs, no outputs, no Modbus device. The runtime starts its last program
#: when it boots, and this one can move nothing.
EMPTY_PROGRAM = """PROGRAM no_program
  VAR
    nothing : BOOL;
  END_VAR
  nothing := FALSE;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#100ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : no_program;
  END_RESOURCE
END_CONFIGURATION
"""

#: Readings of ``ERROR`` in a row before the empty program is loaded over the crashed one. The
#: runtime also says ``ERROR`` for a moment while it restarts itself.
FAULTS_BEFORE_OVERWRITE = 10

#: Nothing drives the outputs in these states.
HALTED = frozenset({RuntimeState.STOPPED, RuntimeState.EMPTY})


class SiteRuntime(Protocol):
    """What the site worker needs from the PLC runtime (``OpenPlcV4Adapter`` has it)."""

    async def version(self) -> str: ...

    async def upload(self, package: bytes) -> BuildResult: ...

    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    async def status(self) -> RuntimeStatus: ...

    async def program_md5(self) -> str: ...

    async def read_once(self, watched: Sequence[WatchedVariable]) -> tuple[bool | int, ...]: ...


Compile = Callable[[str], CompiledProgram | CompileResult]


class _FailedError(Exception):
    def __init__(self, failure: DeploymentFailure, note: str = "") -> None:
        super().__init__(note or failure.value)
        self.failure = failure


class _StoppedError(Exception):
    """A stop arrived while the deployment was on its way."""


class SiteLockedError(Exception):
    """Another worker already serves this site."""


@dataclass(frozen=True)
class _Order:
    """A claimed deployment with everything the worker needs, read once."""

    id: uuid.UUID
    source: str
    program_sha256: str
    profile: TargetProfile
    plant: Plant
    compiler: dict[str, Any]
    runtime_version: str | None


def md5(source: str) -> str:
    """How the runtime names a program (``PROGRAM_MD5`` in the package)."""
    return hashlib.md5(source.encode("utf-8"), usedforsecurity=False).hexdigest()


EMPTY_MD5 = md5(EMPTY_PROGRAM)


class SiteWorker:
    def __init__(
        self,
        *,
        site_id: str,
        board_link: str,
        engine: AsyncEngine,
        session_factory: async_sessionmaker[AsyncSession],
        service: DeploymentService,
        runs: RunsModule,
        plants: PlantRegistry,
        runtime: SiteRuntime,
        compile_program: Compile,
        stop_timeout_seconds: float = STOP_TIMEOUT_SECONDS,
        poll_seconds: float = POLL_SECONDS,
    ) -> None:
        self._site = site_id
        self._link = board_link
        self._engine = engine
        self._sessions = session_factory
        self._service = service
        self._runs = runs
        self._plants = plants
        self._runtime = runtime
        self._compile = compile_program
        self._stop_timeout = stop_timeout_seconds
        self._poll = poll_seconds
        self._lock: AsyncConnection | None = None
        self._empty_package: bytes | None = None
        self._next_expiry = 0.0
        #: The inputs that show whether the board answers, for one program.
        self._closed_inputs: tuple[str, tuple[WatchedVariable, ...]] | None = None

    # --- life cycle -----------------------------------------------------------------------

    async def acquire(self) -> None:
        """Become the only worker of this site, for as long as the connection lives."""
        connection = await self._engine.connect()
        key = f"site:{self._site}"
        held = await connection.scalar(
            text("SELECT pg_try_advisory_lock(hashtextextended(:key, 0))"), {"key": key}
        )
        await connection.commit()
        if not held:
            await connection.close()
            raise SiteLockedError(f"Another worker already serves the site {self._site!r}.")
        self._lock = connection

    async def release(self) -> None:
        connection, self._lock = self._lock, None
        if connection is not None:
            # Back in the pool, the connection would go on holding the lock.
            await connection.invalidate()
            await connection.close()

    async def serve(self) -> None:
        """Serve the site until cancelled, through failures of the database.

        A worker that gave up could not carry out a stop. Only a second worker is an error.
        """
        await self.acquire()
        while True:
            try:
                await self.run()
            except (SQLAlchemyError, OSError) as error:
                log.error("site.database_lost", error=type(error).__name__)
            await self._take_over_again()

    async def _take_over_again(self) -> None:
        while True:
            await asyncio.sleep(RECONNECT_SECONDS)
            try:
                await self.release()
                await self.acquire()
            except (SQLAlchemyError, OSError, SiteLockedError) as error:
                log.warning("site.waiting_for_database", error=type(error).__name__)
            else:
                return

    async def run(self) -> None:
        """Serve the site until cancelled, or until the connection with the lock is lost."""
        await self.recover()
        status = asyncio.create_task(self._status_loop())
        try:
            while True:
                try:
                    await self.tick()
                except PlcError as error:
                    log.warning("site.step_failed", error=type(error).__name__, reason=str(error))
                await asyncio.sleep(self._poll)
        finally:
            status.cancel()

    async def _status_loop(self) -> None:
        while True:
            try:
                await self.refresh_status()
            except Exception as error:  # the next round tries again; the status turns stale
                log.warning("site.status_failed", error=type(error).__name__)
            await asyncio.sleep(STATUS_SECONDS)

    async def recover(self) -> None:
        """End what a lost worker left ``deploying``. The runtime is stopped by the next tick."""
        async with self._sessions() as db:
            target = await self._locked_target(db)
            if target is None:
                return
            for row in await self._rows(db, target, DeploymentStatus.DEPLOYING):
                log.warning("site.recovered", deployment_id=str(row.id))
                await self._end_failed(db, row, DeploymentFailure.WORKER_LOST)
            await db.commit()

    async def tick(self) -> None:
        """Do the most urgent thing there is, if there is one."""
        if self._lock is not None:
            await self._lock.execute(text("SELECT 1"))
            await self._lock.commit()
        async with self._sessions() as db:
            target = await self._service.site_target(db, self._site)
            if target is None:
                return
            target_id = target.id
            stopping = await self._stop_is_requested(db, target_id)
            waiting = await self._first(db, target_id, DeploymentStatus.APPROVED)
            leftover = await self._leftover(db, target_id)
        if stopping:
            await self._stop_the_rig()
        elif waiting is not None:
            await self._deploy(waiting)
        elif leftover:
            await self._clear()
        else:
            await self._expire()

    # --- stopping -------------------------------------------------------------------------

    async def _halt(self) -> bool:
        """Command a stop, and wait for the runtime to say that nothing runs.

        A runtime whose program crashed says ``ERROR`` and keeps saying it after a stop. Then the
        empty program takes the place of the crashed one, and its name is the proof.
        """
        deadline = time.monotonic() + self._stop_timeout
        faults = 0
        while True:
            state = (await self._runtime.status()).state
            if state in HALTED:
                return True
            try:
                await self._runtime.stop()
            except RuntimeCommandError as error:
                log.warning("site.stop_refused", reason=str(error))
            state = (await self._runtime.status()).state
            if state in HALTED:
                return True
            faults = faults + 1 if state is RuntimeState.ERROR else 0
            if faults == FAULTS_BEFORE_OVERWRITE and await self._overwrite():
                return True
            if time.monotonic() > deadline:
                log.error("site.stop_unconfirmed", state=state.value)
                return False
            await asyncio.sleep(min(0.2, self._poll))

    async def _overwrite(self) -> bool:
        log.warning("site.overwriting_crashed_program")
        await self._runtime.upload(await self._empty())
        await self._runtime.start()
        await self._runs_now(EMPTY_PROGRAM)
        return True

    async def _stop_the_rig(self) -> bool:
        if not await self._halt():
            return False
        async with self._sessions() as db:
            target = await self._locked_target(db)
            if target is None:
                return True
            rows = await self._rows(
                db, target, DeploymentStatus.DEPLOYING, DeploymentStatus.RUNNING
            )
            for row in rows:
                if row.stop_requested_at is None:
                    continue
                row.status = DeploymentStatus.STOPPED.value
                row.stop_reason = StopReason.MEMBER.value
                row.ended_at = utcnow()
                await self._record(db, DeploymentAudit.STOPPED, row, actor=row.stopped_by_user_id)
            await db.commit()
        log.info("site.stopped")
        return True

    async def _clear(self) -> None:
        """Replace a program that ended by the empty one, without starting it."""
        if not await self._halt():
            return
        await self._runtime.upload(await self._empty())
        async with self._sessions() as db:
            target = await self._locked_target(db)
            if target is not None:
                await self._forget_programs(db, target)
                await db.commit()
        log.info("site.cleared")

    async def _empty(self) -> bytes:
        if self._empty_package is None:
            compiled = await asyncio.to_thread(self._compile, EMPTY_PROGRAM)
            if not isinstance(compiled, CompiledProgram):
                raise ProgramNotDeployableError("The empty program does not compile.")
            self._empty_package = ProgramPackager().package(compiled)
        return self._empty_package

    async def prepare(self) -> None:
        """Compile the empty program now, so that a stop never waits for the compiler."""
        await self._empty()

    async def idle(self) -> bool:
        """Nothing runs at the site and nothing is about to."""
        async with self._sessions() as db:
            target = await self._service.site_target(db, self._site)
            if target is None:
                return True
            open_ = (
                DeploymentStatus.APPROVED,
                DeploymentStatus.DEPLOYING,
                DeploymentStatus.RUNNING,
            )
            return not await self._rows(db, target, *open_)

    async def clear(self) -> None:
        """Stop what runs and load the empty program, after a test that this worker locked out."""
        await self._clear()

    # --- deploying ------------------------------------------------------------------------

    async def _deploy(self, deployment_id: uuid.UUID) -> None:
        order = await self._claim(deployment_id)
        if order is None:
            return
        log.info("site.deploying", deployment_id=str(order.id))
        try:
            started_from = await self._replace(order, await self._prepare(order))
        except _StoppedError:
            log.info("site.deploy_stopped", deployment_id=str(order.id))
            return
        except _FailedError as error:
            await self._fail(order.id, error.failure, str(error))
        except RuntimeUnavailableError as error:
            await self._fail(order.id, DeploymentFailure.RUNTIME_UNREACHABLE, str(error))
        except Exception as error:
            log.exception("site.deploy_crashed", deployment_id=str(order.id))
            await self._fail(order.id, DeploymentFailure.INTERNAL, type(error).__name__)
        else:
            log.info("site.running", deployment_id=str(order.id), **started_from)

    async def _claim(self, deployment_id: uuid.UUID) -> _Order | None:
        """Take an approved deployment and check that what was approved is still so."""
        async with self._sessions() as db:
            target = await self._locked_target(db)
            row = await db.get(Deployment, deployment_id, populate_existing=True)
            if target is None or row is None or row.status != DeploymentStatus.APPROVED:
                return None
            row.status = DeploymentStatus.DEPLOYING.value
            await db.flush()
            version = await db.get(TargetVersion, row.target_version_id)
            run = await self._runs.runs.get_any(db, row.run_id)
            program = await self._service.program(db, row)
            assert version is not None and run is not None  # noqa: S101 - foreign keys
            profile = load_target_profile(version.profile)
            found = problems(run, program, profile, self._plants)
            changed = version.version != target.current_version or bool(found)
            if changed:
                log.warning("site.approval_outdated", reasons=[p.reason.value for p in found])
                await self._end_failed(db, row, DeploymentFailure.APPROVAL_OUTDATED)
                await db.commit()
                return None
            used: dict[str, Any] = run.provenance
            runtime: dict[str, Any] = used.get("runtime") or {}
            order = _Order(
                id=row.id,
                source=program.source,
                program_sha256=row.program_sha256,
                profile=profile,
                plant=self._plants.get(profile.plant),
                compiler=used.get("compiler") or {},
                runtime_version=runtime.get("version"),
            )
            await db.commit()
            return order

    async def _prepare(self, order: _Order) -> bytes:
        """Everything that can fail without touching the runtime."""
        if hashlib.sha256(order.source.encode("utf-8")).hexdigest() != order.program_sha256:
            raise _FailedError(DeploymentFailure.PROGRAM_CHANGED)
        version = await self._runtime.version()
        if version != order.runtime_version:
            raise _FailedError(
                DeploymentFailure.TOOLCHAIN_CHANGED,
                f"runtime {version}, the run used {order.runtime_version}",
            )
        try:
            compiled = await self._unless_stopped(asyncio.to_thread(self._compile, order.source))
            result = compiled.result if isinstance(compiled, CompiledProgram) else compiled
            identity = {"name": result.compiler.name, "version": result.compiler.version}
            if identity != order.compiler:
                raise _FailedError(DeploymentFailure.TOOLCHAIN_CHANGED, f"compiler {identity}")
            if not isinstance(compiled, CompiledProgram):
                raise _FailedError(DeploymentFailure.COMPILE_FAILED)
            device = board_device(order.plant, order.profile, self._link)
            return ProgramPackager().package(compiled, [device])
        except PlcError as error:
            raise _FailedError(DeploymentFailure.COMPILE_FAILED, str(error)) from error

    async def _replace(self, order: _Order, package: bytes) -> dict[str, Any]:
        if not await self._halt():
            raise _FailedError(DeploymentFailure.STOP_FAILED)
        await self._old_program_stopped(order.id)
        try:
            build = await self._unless_stopped(self._runtime.upload(package))
        except (RuntimeBuildError, RuntimeUploadError) as error:
            raise _FailedError(DeploymentFailure.BUILD_FAILED, str(error)) from error
        async with self._sessions() as db:
            if await self._stop_is_requested(db, await self._target_id(db)):
                await self._stop_the_rig()
                raise _StoppedError
        try:
            await self._runtime.start()
            await self._runs_now(order.source)
        except RuntimeCommandError as error:
            raise _FailedError(DeploymentFailure.START_FAILED, str(error)) from error
        evidence = {
            "compiler": order.compiler,
            "runtime": {"version": build.runtime_version, "image": build.runtime_image},
        }
        async with self._sessions() as db:
            await self._locked_target(db)
            row = await db.get(Deployment, order.id, populate_existing=True)
            assert row is not None  # noqa: S101 - deployments are never deleted while one runs
            row.status = DeploymentStatus.RUNNING.value
            row.started_at = utcnow()
            await self._record(db, DeploymentAudit.RUNNING, row, details=evidence)
            await db.commit()
        return evidence

    async def _runs_now(self, source: str) -> None:
        """The runtime says that this program runs, not only that it runs."""
        deadline = time.monotonic() + START_TIMEOUT_SECONDS
        while True:
            state = (await self._runtime.status()).state
            if state is RuntimeState.RUNNING:
                try:
                    running = await self._runtime.program_md5()
                except PlcError:
                    running = None
                if running == md5(source):
                    return
                if running is not None:
                    raise RuntimeCommandError("The runtime runs another program.")
            if time.monotonic() > deadline:
                raise RuntimeCommandError(f"The program did not start ({state.value}).")
            await asyncio.sleep(min(0.2, self._poll))

    async def _unless_stopped[T](self, work: Awaitable[T]) -> T:
        """Wait for ``work`` and stop the rig meanwhile if someone asks for it.

        The work itself cannot be cut short: a build goes on in the runtime. Its result is unused.
        """
        task = asyncio.ensure_future(work)
        stopped = False
        while not task.done():
            await asyncio.wait({task}, timeout=self._poll)
            if not stopped:
                async with self._sessions() as db:
                    requested = await self._stop_is_requested(db, await self._target_id(db))
                try:
                    stopped = requested and await self._stop_the_rig()
                except PlcError as error:
                    log.warning("site.stop_failed", reason=str(error))
        async with self._sessions() as db:
            requested = await self._stop_is_requested(db, await self._target_id(db))
        if stopped or requested:
            task.exception()  # retrieved, so that asyncio does not report it as lost
            raise _StoppedError
        return task.result()

    async def _old_program_stopped(self, new_id: uuid.UUID) -> None:
        """The runtime is halted: end the old deployment, and mark whose program comes next."""
        async with self._sessions() as db:
            target = await self._locked_target(db)
            assert target is not None  # noqa: S101 - it has a deployment
            for old in await self._rows(db, target, DeploymentStatus.RUNNING):
                old.status = DeploymentStatus.STOPPED.value
                old.stop_reason = StopReason.REPLACED.value
                old.ended_at = utcnow()
                await self._record(
                    db, DeploymentAudit.REPLACED, old, details={"replaced_by": str(new_id)}
                )
            await db.flush()
            await self._forget_programs(db, target)
            new = await db.get(Deployment, new_id, populate_existing=True)
            assert new is not None  # noqa: S101 - claimed above
            new.on_runtime = True
            await db.commit()

    async def _fail(self, deployment_id: uuid.UUID, failure: DeploymentFailure, note: str) -> None:
        log.error("site.deploy_failed", failure=failure.value, reason=note[:500])
        async with self._sessions() as db:
            target = await self._locked_target(db)
            row = await db.get(Deployment, deployment_id, populate_existing=True)
            if target is None or row is None or row.status != DeploymentStatus.DEPLOYING:
                return
            await self._end_failed(db, row, failure)
            if failure is DeploymentFailure.STOP_FAILED:
                # The approval said that the old program stops, so go on trying.
                for old in await self._rows(db, target, DeploymentStatus.RUNNING):
                    old.stop_requested_at = old.stop_requested_at or utcnow()
                    old.stopped_by_user_id = old.stopped_by_user_id or row.approved_by_user_id
            await db.commit()
        # A program that was loaded is stopped and cleared by the next tick (``on_runtime``).

    # --- status ---------------------------------------------------------------------------

    async def refresh_status(self) -> None:
        async with self._sessions() as db:
            target = await self._service.site_target(db, self._site)
            if target is None:
                return
            target_id = target.id
            running = await db.scalar(
                select(Deployment)
                .where(Deployment.target_id == target_id)
                .where(Deployment.status == DeploymentStatus.RUNNING.value)
            )
            source = (await self._service.program(db, running)).source if running else None
            loaded = await db.scalar(
                select(Deployment.id)
                .where(Deployment.target_id == target_id)
                .where(Deployment.on_runtime)
                .limit(1)
            )
        values = {
            "checked_at": utcnow(),
            **await self._read_runtime(source, cleared=loaded is None),
        }
        async with self._sessions() as db:
            statement = insert(TargetState).values(target_id=target_id, **values)
            await db.execute(
                statement.on_conflict_do_update(index_elements=[TargetState.target_id], set_=values)
            )
            await db.commit()

    async def _read_runtime(self, source: str | None, *, cleared: bool) -> dict[str, Any]:
        found: dict[str, Any] = {"program": "unknown", "board": "unknown", "runtime_version": None}
        try:
            found["runtime_version"] = (await self._runtime.version())[:64]
            state = (await self._runtime.status()).state
            if state is RuntimeState.UNKNOWN:  # between two states: look again
                await asyncio.sleep(1)
                state = (await self._runtime.status()).state
        except PlcError:
            return {**found, "runtime": "unreachable"}
        if state is not RuntimeState.RUNNING:
            halted = state in HALTED
            found["runtime"] = "stopped" if halted or state is RuntimeState.INIT else "fault"
            found["program"] = "cleared" if halted and cleared else "unknown"
            return found
        found["runtime"] = "running"
        try:
            running = await self._runtime.program_md5()
        except PlcError:
            return found
        if running == EMPTY_MD5:
            found["program"] = "cleared"
        elif source is not None and running == md5(source):
            found["program"] = "deployed"
            found["board"] = await self._read_board(source)
        else:
            found["program"] = "other"
        return found

    async def _read_board(self, source: str) -> str:
        """``ok`` when a normally closed input reads closed: a lost link reads 0 everywhere."""
        try:
            watched = await self._closed_input_variables(source)
            if not watched:
                return "unknown"
            return "ok" if any(await self._runtime.read_once(watched)) else "no_signal"
        except PlcError as error:
            log.warning("site.board_unread", reason=str(error))
            return "unknown"

    async def _closed_input_variables(self, source: str) -> tuple[WatchedVariable, ...]:
        key = md5(source)
        if self._closed_inputs is None or self._closed_inputs[0] != key:
            async with self._sessions() as db:
                target = await self._service.site_target(db, self._site)
                if target is None:
                    return ()
                view = await self._service.target(db, target.organization_id, target.id)
            closed = {
                point.iec_location
                for point in self._plants.get(view.profile.plant).spec.io
                if point.direction == "input" and point.active == "low"
            }
            program = outline(source)
            located = program.located if program else {}
            names = [name for name, address in located.items() if address in closed]
            compiled = await asyncio.to_thread(self._compile, source)
            files = compiled.files if isinstance(compiled, CompiledProgram) else {}
            watched = watched_variables(files.get("debug-map.json", ""), names)
            self._closed_inputs = (key, watched)
        return self._closed_inputs[1]

    # --- database helpers -----------------------------------------------------------------

    async def _target_id(self, db: AsyncSession) -> uuid.UUID:
        target = await self._service.site_target(db, self._site)
        assert target is not None  # noqa: S101 - a target with a deployment is not deleted
        return target.id

    async def _locked_target(self, db: AsyncSession) -> Target | None:
        return await db.scalar(
            select(Target)
            .where(Target.site_id == self._site)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    @staticmethod
    async def _rows(
        db: AsyncSession, target: Target, *statuses: DeploymentStatus
    ) -> list[Deployment]:
        return list(
            await db.scalars(
                select(Deployment)
                .where(Deployment.target_id == target.id)
                .where(Deployment.status.in_([status.value for status in statuses]))
                .execution_options(populate_existing=True)
            )
        )

    @staticmethod
    async def _first(
        db: AsyncSession, target_id: uuid.UUID, status: DeploymentStatus
    ) -> uuid.UUID | None:
        return await db.scalar(
            select(Deployment.id)
            .where(Deployment.target_id == target_id)
            .where(Deployment.status == status.value)
            .limit(1)
        )

    @staticmethod
    async def _stop_is_requested(db: AsyncSession, target_id: uuid.UUID) -> bool:
        on_the_rig = (DeploymentStatus.DEPLOYING.value, DeploymentStatus.RUNNING.value)
        found = await db.scalar(
            select(Deployment.id)
            .where(Deployment.target_id == target_id)
            .where(Deployment.status.in_(on_the_rig))
            .where(Deployment.stop_requested_at.is_not(None))
            .limit(1)
        )
        return found is not None

    @staticmethod
    async def _leftover(db: AsyncSession, target_id: uuid.UUID) -> bool:
        """Whether the runtime may hold a program that ended, and none that runs."""
        rows = (
            await db.execute(
                select(Deployment.status, Deployment.on_runtime)
                .where(Deployment.target_id == target_id)
                .where(Deployment.on_runtime | (Deployment.status == DeploymentStatus.RUNNING))
            )
        ).all()
        ended = {status.value for status in FINAL}
        return any(status in ended for status, _ in rows) and not any(
            status == DeploymentStatus.RUNNING for status, _ in rows
        )

    @staticmethod
    async def _forget_programs(db: AsyncSession, target: Target) -> None:
        """The runtime no longer holds the program of any deployment that ended."""
        rows = await db.scalars(
            select(Deployment)
            .where(Deployment.target_id == target.id)
            .where(Deployment.on_runtime)
            .where(Deployment.status.in_([status.value for status in FINAL]))
        )
        for row in rows:
            row.on_runtime = False

    async def _end_failed(
        self, db: AsyncSession, row: Deployment, failure: DeploymentFailure
    ) -> None:
        row.status = DeploymentStatus.FAILED.value
        row.failure = failure.value
        row.ended_at = utcnow()
        await self._record(db, DeploymentAudit.FAILED, row, details={"failure": failure.value})

    async def _expire(self) -> None:
        if time.monotonic() < self._next_expiry:
            return
        self._next_expiry = time.monotonic() + EXPIRE_SECONDS
        async with self._sessions() as db:
            target = await self._locked_target(db)
            if target is None:
                return
            for row in await self._rows(db, target, DeploymentStatus.REQUESTED):
                if row.expires_at <= utcnow():
                    version = await db.get(TargetVersion, row.target_version_id)
                    await self._service.expire(db, row, version.version if version else 0)
            await db.commit()

    @staticmethod
    async def _record(
        db: AsyncSession,
        event: DeploymentAudit,
        row: Deployment,
        *,
        actor: uuid.UUID | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        version = await db.get(TargetVersion, row.target_version_id)
        audit.record(
            db,
            event,
            RequestMeta(),
            actor_user_id=actor,
            organization_id=row.organization_id,
            details={**facts(row, version.version if version else 0), **(details or {})},
        )
