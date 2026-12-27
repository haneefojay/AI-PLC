"""Verification runs (docs/specs/runs.md): creation with quotas, the state machine, cancel.

The service is the only writer of ``runs``. Every status change is a conditional ``UPDATE``
(``WHERE status IN (...)``) that also reserves the sequence numbers of the events it writes, so
two writers (the API cancelling, the worker advancing, the maintenance job expiring) can never
both win, and a finished run never changes. The migration's trigger enforces the same rules.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, func, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, NotFoundError, RateLimitedError, RunsPausedError
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules import audit
from aiplc_core.modules.organizations import require_active
from aiplc_core.modules.plants import simulator_errors
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs import events
from aiplc_core.modules.runs.audit import AuditType
from aiplc_core.modules.runs.events import EventType, Outbox
from aiplc_core.modules.runs.hooks import AgentHooks
from aiplc_core.modules.runs.limits import (
    TYPICAL_START_SECONDS,
    seconds_left,
    time_limit_seconds,
)
from aiplc_core.modules.runs.models import (
    ACTIVE,
    CATEGORIES,
    RUNNING,
    TERMINAL,
    TRANSITIONS,
    FailureCategory,
    ProgramVersion,
    Run,
    RunEvent,
    RunIntake,
    RunLane,
    RunMode,
    RunStatus,
    VerificationLevel,
)
from aiplc_core.modules.runs.programs import ARCHIVED, ProgramService
from aiplc_core.modules.usage import UsageKey, UsageService, next_reset, require_ai, utc_day
from aiplc_ladder import same_logic
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import ScenarioStart
from aiplc_simulator.registry import PlantRegistry

NOT_FOUND = "Run not found."
EXECUTE_JOB = "runs.execute"
EXECUTE_LONG_JOB = "runs.execute_long"
#: ``Retry-After`` hint for the concurrent-run limit: poll again shortly.
CONCURRENT_RETRY_SECONDS = 10


@dataclass(frozen=True)
class RunUsage:
    day: str
    used_today: int
    daily_limit: int
    active: int
    concurrent_limit: int
    long_active: int
    long_concurrent_limit: int
    resets_at: datetime


def execute_job(lane: str) -> str:
    """The job that runs a run of this lane."""
    return EXECUTE_LONG_JOB if lane == RunLane.LONG else EXECUTE_JOB


def estimated_seconds_left(run: Run) -> int | None:
    """About how long a running manual run still needs (docs/specs/runs.md section 2)."""
    if run.mode != RunMode.MANUAL or not RunStatus(run.status).running:
        return None
    if run.status == RunStatus.EVALUATING:
        return 0
    started = run.scenario_started_at
    elapsed = None if started is None else max(0.0, (utcnow() - started).total_seconds())
    left = seconds_left(run.plan["scenarios"], run.scenarios_done, in_scenario_for=elapsed)
    return left + (TYPICAL_START_SECONDS if run.scenarios_done == 0 and started is None else 0)


def plan_for(plant: Plant) -> dict[str, Any]:
    """What the run will verify: every scenario and fault case of the plant, in run order.

    That is plant order; a long run starts with the shortest, because it ends at the first failure.
    """
    scenarios = list(plant.spec.scenarios)
    if plant.rig_times:
        scenarios.sort(key=lambda scenario: scenario.duration_s)
    return {
        "plant_name": plant.spec.name,
        "scenarios": [
            {
                "id": scenario.id,
                "description": scenario.description,
                "initial": (scenario.initial or ScenarioStart()).model_dump(mode="json"),
                "faults": list(scenario.faults),
                "duration_ms": round(scenario.duration_s * 1000),
            }
            for scenario in scenarios
        ],
    }


def _values(statuses: Iterable[RunStatus]) -> list[str]:
    return [status.value for status in statuses]


class RunService:
    def __init__(
        self,
        *,
        programs: ProgramService,
        projects: ProjectService,
        plants: PlantRegistry,
        usage: UsageService,
        time_limit_cap_seconds: int,
        long_time_limit_cap_seconds: int,
    ) -> None:
        self._programs = programs
        self._projects = projects
        self._plants = plants
        self._usage = usage
        self.agent: AgentHooks | None = None
        self._cap = time_limit_cap_seconds
        self._long_cap = long_time_limit_cap_seconds

    # --- reads ----------------------------------------------------------------------------

    async def get(self, db: AsyncSession, organization_id: uuid.UUID, run_id: uuid.UUID) -> Run:
        run = await db.scalar(
            select(Run).where(Run.id == run_id).where(Run.organization_id == organization_id)
        )
        if run is None:
            raise NotFoundError(NOT_FOUND)
        return run

    async def latest_verdict(
        self, db: AsyncSession, organization_id: uuid.UUID, program_id: uuid.UUID
    ) -> Run | None:
        """The newest run that passed or failed this version. Other endings conclude nothing."""
        return await db.scalar(
            select(Run)
            .where(Run.organization_id == organization_id, Run.program_id == program_id)
            .where(Run.status.in_(_values((RunStatus.PASSED, RunStatus.FAILED))))
            .order_by(Run.finished_at.desc(), Run.id.desc())
            .limit(1)
        )

    async def tool_activity(self, db: AsyncSession, run: Run) -> list[dict[str, Any]]:
        rows = await db.scalars(
            select(RunEvent)
            .where(RunEvent.run_id == run.id, RunEvent.type.in_(("tool_call", "tool_result")))
            .order_by(RunEvent.seq)
        )
        return [events.envelope(row) for row in rows]

    async def get_any(self, db: AsyncSession, run_id: uuid.UUID) -> Run | None:
        """For the worker and maintenance, which act on runs, not for a member."""
        return await db.get(Run, run_id, populate_existing=True)

    async def list(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        program_id: uuid.UUID | None,
        limit: int,
        cursor: str | None,
    ) -> Page[Run]:
        await self._projects.get(db, organization_id, project_id)
        stmt = select(Run).where(Run.organization_id == organization_id)
        stmt = stmt.where(Run.project_id == project_id)
        if program_id is not None:
            stmt = stmt.where(Run.program_id == program_id)
        after = decode_cursor(cursor)
        if after is not None:
            stmt = stmt.where(Run.id < after)
        rows = list(await db.scalars(stmt.order_by(Run.id.desc()).limit(limit + 1)))
        items = rows[:limit]
        has_more = len(rows) > limit
        return Page(items, encode_cursor(items[-1].id) if has_more and items else None)

    async def queue_positions(self, db: AsyncSession, runs: Iterable[Run]) -> dict[uuid.UUID, int]:
        """1 + the queued runs of its lane ahead of each queued run (all organisations)."""
        positions: dict[uuid.UUID, int] = {}
        for run in runs:
            if run.status != RunStatus.QUEUED:
                continue
            ahead = await db.scalar(
                select(func.count())
                .select_from(Run)
                .where(Run.status == RunStatus.QUEUED.value)
                .where(Run.lane == run.lane)
                .where(Run.id < run.id)
            )
            positions[run.id] = int(ahead or 0) + 1
        return positions

    async def active_count(
        self, db: AsyncSession, user_id: uuid.UUID, lane: RunLane = RunLane.STANDARD
    ) -> int:
        count = await db.scalar(
            select(func.count())
            .select_from(Run)
            .where(Run.created_by_user_id == user_id)
            .where(Run.lane == lane.value)
            .where(Run.status.in_(_values(ACTIVE)))
        )
        return int(count or 0)

    async def usage(
        self, db: AsyncSession, *, user_id: uuid.UUID, organization_id: uuid.UUID | None
    ) -> RunUsage:
        day = utc_day()
        return RunUsage(
            day=day.isoformat(),
            used_today=await self._usage.used(db, UsageKey.RUNS_DAILY, subject_id=user_id, day=day),
            daily_limit=await self._usage.limit_for(
                db, UsageKey.RUNS_DAILY, user_id=user_id, organization_id=organization_id
            ),
            active=await self.active_count(db, user_id),
            concurrent_limit=await self._usage.limit_for(
                db, UsageKey.RUNS_CONCURRENT, user_id=user_id, organization_id=organization_id
            ),
            long_active=await self.active_count(db, user_id, RunLane.LONG),
            long_concurrent_limit=await self._usage.limit_for(
                db, UsageKey.LONG_RUNS_CONCURRENT, user_id=user_id, organization_id=organization_id
            ),
            resets_at=next_reset(day),
        )

    # --- create and cancel (members) --------------------------------------------------------

    async def create(
        self,
        uow: UnitOfWork,
        outbox: Outbox,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        program_id: uuid.UUID | None,
        plant_id: str | None,
        spec_version_id: uuid.UUID | None = None,
        seed: int,
        mode: RunMode = RunMode.MANUAL,
    ) -> Run:
        db = uow.session
        await admit(db, organization_id, mode == RunMode.AGENT)
        same_logic_as: dict[str, Any] | None = None
        if mode == RunMode.AGENT and self.agent and spec_version_id:
            project_id, plant = await self.agent.prepare(
                db, organization_id, spec_version_id, plant_id
            )
            program_id = None
            digest = None
        elif mode == RunMode.MANUAL and program_id and plant_id and spec_version_id is None:
            program = await self._programs.get(db, organization_id, program_id)
            project_id = program.project_id
            digest = program.sha256
            with simulator_errors():
                plant = self._plants.get(plant_id)
            if plant.rig_times:
                same_logic_as = await self._same_logic_passed(db, program, plant)
        else:
            raise ConflictError("Invalid run inputs.")
        project = await self._projects.get(db, organization_id, project_id)
        if project.archived_at is not None:
            raise ConflictError(ARCHIVED)
        plan = plan_for(plant)
        level = VerificationLevel.REFERENCE_PLANT
        if plant_id is None:
            level = VerificationLevel.SPECIFICATION
            plan["bench"] = plant.document
        elif mode == RunMode.AGENT and plant_id.startswith("composed-"):
            level = VerificationLevel.COMPOSED_PLANT
            plan["bench"] = plant.document

        # One creation at a time per user, so the concurrent limit cannot be raced past.
        await db.execute(
            select(func.pg_advisory_xact_lock(func.hashtextextended(f"runs:{user_id}", 0)))
        )
        lane = RunLane.LONG if plant.rig_times else RunLane.STANDARD
        await self._check_quotas(db, user_id=user_id, organization_id=organization_id, lane=lane)

        run = self._new_run(
            plant,
            plan,
            level,
            organization_id=organization_id,
            project_id=project_id,
            user_id=user_id,
            spec_version_id=spec_version_id,
            program=None if program_id is None or digest is None else (program_id, digest),
            seed=seed,
            agent_config=self.agent.pins() if self.agent and mode == RunMode.AGENT else None,
        )
        if same_logic_as is not None:
            run.provenance = {**run.provenance, "same_logic_as": same_logic_as}
        db.add(run)
        await db.flush()
        audit.record(
            db,
            AuditType.RUN_CREATED,
            meta,
            actor_user_id=user_id,
            organization_id=organization_id,
            details={"run_id": str(run.id), "program_sha256": digest, "plant": plant.id},
        )
        uow.enqueue_after_commit(execute_job(run.lane), {"run_id": str(run.id)})
        return run

    async def _same_logic_passed(
        self, db: AsyncSession, program: ProgramVersion, plant: Plant
    ) -> dict[str, Any]:
        """The version of the same logic that passed on the base plant (section 12), or refuse."""
        assert plant.spec.rig_time_of is not None  # noqa: S101 - the caller checked it
        with simulator_errors():
            base = self._plants.get(plant.spec.rig_time_of)
        rows = await db.execute(
            select(ProgramVersion, Run.id)
            .join(Run, Run.program_id == ProgramVersion.id)
            .where(Run.organization_id == program.organization_id)
            .where(Run.project_id == program.project_id)
            .where(Run.plant_id == base.id, Run.plant_version == base.version)
            .where(Run.status == RunStatus.PASSED.value)
            .order_by(ProgramVersion.version.desc(), Run.id.desc())
        )
        passed: dict[uuid.UUID, tuple[ProgramVersion, uuid.UUID]] = {}
        for version, run_id in rows:
            passed.setdefault(version.id, (version, run_id))  # the latest run of each version
        for version, run_id in passed.values():
            if same_logic(version.source, program.source):
                return {
                    "program_id": str(version.id),
                    "version": version.version,
                    "run_id": str(run_id),
                }
        raise ConflictError(
            f"First pass this logic on “{base.spec.name}”. The program for “{plant.spec.name}” may"
            " differ from it only in the values of its named times.",
            details=[{"reason": "same_logic_not_passed", "plant_id": base.id}],
        )

    def _new_run(
        self,
        plant: Plant,
        plan: dict[str, Any],
        level: VerificationLevel,
        *,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        user_id: uuid.UUID,
        spec_version_id: uuid.UUID | None,
        program: tuple[uuid.UUID, str] | None,
        seed: int,
        agent_config: dict[str, Any] | None,
        benchmark_id: uuid.UUID | None = None,
    ) -> Run:
        """An agent run for ``spec_version_id``, or a manual one of ``program`` (id and hash)."""
        program_id, digest = program or (None, None)
        now = utcnow()
        return Run(
            organization_id=organization_id,
            project_id=project_id,
            spec_version_id=spec_version_id,
            verification_level=level.value,
            program_id=program_id,
            program_sha256=digest,
            plant_id=plant.id,
            plant_version=plant.version,
            mode=(RunMode.AGENT if spec_version_id else RunMode.MANUAL).value,
            lane=(RunLane.LONG if plant.rig_times else RunLane.STANDARD).value,
            status=RunStatus.QUEUED.value,
            seed=seed,
            time_limit_seconds=self._cap
            if spec_version_id
            else time_limit_seconds(
                plant, cap_seconds=self._long_cap if plant.rig_times else self._cap
            ),
            scenarios_total=len(plant.spec.scenarios),
            scenarios_done=0,
            last_event_seq=0,
            attempt=0,
            plan=plan,
            agent_config=agent_config,
            benchmark_id=benchmark_id,
            provenance={
                "program_sha256": digest,
                "plant_version": plant.version,
                "seed": seed,
            },
            created_by_user_id=user_id,
            created_at=now,
            enqueued_at=now,
        )

    async def create_benchmark(
        self,
        uow: UnitOfWork,
        *,
        benchmark_id: uuid.UUID,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        user_id: uuid.UUID,
        plant: Plant,
        seed: int,
        spec_version_id: uuid.UUID | None = None,
        program_id: uuid.UUID | None = None,
        agent_config: dict[str, Any] | None = None,
    ) -> Run:
        """A run of the benchmark (section 11): its own plant, no member quota. Internal: only
        the evaluation module calls it, and no route reaches it."""
        db = uow.session
        await admit(db, organization_id, spec_version_id is not None)
        if (spec_version_id is None) == (program_id is None) or (
            (spec_version_id is None) != (agent_config is None)
        ):
            raise ValueError("Give a specification with its model settings, or a program")
        program = None
        if program_id is not None:
            version = await self._programs.get(db, organization_id, program_id)
            if version.project_id != project_id:
                raise NotFoundError()
            program = (version.id, version.sha256)
        run = self._new_run(
            plant,
            {**plan_for(plant), "bench": plant.document},
            VerificationLevel.BENCHMARK_TASK,
            organization_id=organization_id,
            project_id=project_id,
            user_id=user_id,
            spec_version_id=spec_version_id,
            program=program,
            seed=seed,
            agent_config=agent_config,
            benchmark_id=benchmark_id,
        )
        db.add(run)
        await db.flush()
        uow.enqueue_after_commit(EXECUTE_JOB, {"run_id": str(run.id)})
        return run

    async def members_waiting(self, db: AsyncSession) -> int:
        """Members' runs that need a run worker now: the benchmark lets them go first."""
        count = await db.scalar(
            select(func.count())
            .select_from(Run)
            .where(Run.benchmark_id.is_(None))
            .where(Run.lane == RunLane.STANDARD.value)
            .where(Run.status.in_(_values(ACTIVE)))
        )
        return int(count or 0)

    async def _check_quotas(
        self, db: AsyncSession, *, user_id: uuid.UUID, organization_id: uuid.UUID, lane: RunLane
    ) -> None:
        long = lane is RunLane.LONG
        concurrent = await self._usage.limit_for(
            db,
            UsageKey.LONG_RUNS_CONCURRENT if long else UsageKey.RUNS_CONCURRENT,
            user_id=user_id,
            organization_id=organization_id,
        )
        active = await self.active_count(db, user_id, lane)
        if active >= concurrent:
            raise RateLimitedError(
                "You already have the maximum number of "
                + ("long runs" if long else "runs")
                + " in progress. Wait for one to finish.",
                retry_after_seconds=CONCURRENT_RETRY_SECONDS,
                details=[
                    {
                        "quota": "concurrent_long_runs" if long else "concurrent_runs",
                        "limit": concurrent,
                        "used": active,
                        "resets_at": None,
                    }
                ],
            )
        daily = await self._usage.limit_for(
            db, UsageKey.RUNS_DAILY, user_id=user_id, organization_id=organization_id
        )
        consumed = await self._usage.consume(
            db, UsageKey.RUNS_DAILY, subject_id=user_id, limit=daily
        )
        if not consumed.ok:
            resets_at = next_reset(consumed.day)
            raise RateLimitedError(
                "You have used today's runs. The limit resets at midnight UTC.",
                retry_after_seconds=max(1, int((resets_at - utcnow()).total_seconds())),
                details=[
                    {
                        "quota": "daily_runs",
                        "limit": daily,
                        "used": consumed.used,
                        "resets_at": resets_at.isoformat().replace("+00:00", "Z"),
                    }
                ],
            )

    async def cancel(
        self,
        db: AsyncSession,
        outbox: Outbox,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        run_id: uuid.UUID,
        staff: bool = False,
    ) -> Run:
        run = await self.get(db, organization_id, run_id)
        if RunStatus(run.status).terminal:
            raise ConflictError("This run has finished.")
        if run.cancel_requested_at is not None:
            return run
        # A queued run ends at once; if a worker claimed it meanwhile, ask the worker instead.
        if not await self.finish(
            db,
            outbox,
            run.id,
            RunStatus.CANCELLED,
            FailureCategory.CANCELLED,
            message="Cancelled by platform staff." if staff else "Cancelled by a member.",
            only_from=(RunStatus.QUEUED,),
        ):
            requested = await db.scalar(
                update(Run)
                .where(Run.id == run.id)
                .where(Run.status.in_(_values(RUNNING)))
                .where(Run.cancel_requested_at.is_(None))
                .values(
                    cancel_requested_at=utcnow(),
                    error_message="Cancelled by platform staff." if staff else None,
                )
                .returning(Run.id)
            )
            if requested is None:
                await db.refresh(run)
                if RunStatus(run.status).terminal:
                    raise ConflictError("This run has finished.")
                return run
            await events.append(
                db, outbox, run.id, [(EventType.LOG, {"level": "info", "message": "Cancelling…"})]
            )
        if not staff:
            audit.record(
                db,
                AuditType.RUN_CANCELLED,
                meta,
                actor_user_id=user_id,
                organization_id=organization_id,
                details={
                    "run_id": str(run.id),
                    "program_sha256": run.program_sha256,
                    "plant": run.plant_id,
                },
            )
        await db.flush()
        await db.refresh(run)
        return run

    # --- the worker's side ------------------------------------------------------------------

    async def claim(
        self, db: AsyncSession, outbox: Outbox, run_id: uuid.UUID, *, worker_id: str
    ) -> Run | None:
        """Take a queued run for this worker (queued → compiling), or None if it is not queued."""
        now = utcnow()
        claimed = await db.scalar(
            update(Run)
            .where(Run.id == run_id)
            .where(Run.status == RunStatus.QUEUED.value)
            .values(
                status=RunStatus.COMPILING.value,
                worker_id=worker_id,
                attempt=Run.attempt + 1,
                started_at=now,
                heartbeat_at=now,
                last_event_seq=Run.last_event_seq + 1,
            )
            .returning(Run.last_event_seq)
        )
        if claimed is None:
            return None
        events.write(
            db, outbox, run_id, claimed, [(EventType.STAGE_CHANGED, {"status": "compiling"})]
        )
        return await self.get_any(db, run_id)

    async def advance(
        self,
        db: AsyncSession,
        outbox: Outbox,
        run_id: uuid.UUID,
        to: RunStatus,
        *,
        worker_id: str,
        values: dict[str, Any] | None = None,
    ) -> bool:
        """Move a running run one step forward (never to a terminal status). False if it has
        moved on meanwhile (finished, or a cancel was requested)."""
        sources = [s for s, targets in TRANSITIONS.items() if to in targets and s in RUNNING]
        if to == RunStatus.COMPILING:
            sources = [RunStatus.SIMULATING]
        if to.terminal or not sources:
            raise ValueError(f"advance() cannot move a run to {to}")
        seq = await db.scalar(
            update(Run)
            .where(Run.id == run_id)
            .where(Run.worker_id == worker_id)
            .where(Run.status.in_(_values(sources)))
            .where(Run.mode == "agent" if to == RunStatus.COMPILING else true())
            .where(Run.cancel_requested_at.is_(None))
            .values(status=to.value, last_event_seq=Run.last_event_seq + 1, **(values or {}))
            .returning(Run.last_event_seq)
        )
        if seq is None:
            return False
        events.write(db, outbox, run_id, seq, [(EventType.STAGE_CHANGED, {"status": to.value})])
        return True

    async def update_progress(
        self, db: AsyncSession, run_id: uuid.UUID, *, worker_id: str, **values: Any
    ) -> None:
        await db.execute(
            update(Run)
            .where(Run.id == run_id)
            .where(Run.worker_id == worker_id)
            .where(Run.status.in_(_values(RUNNING)))
            .values(**values)
        )

    async def heartbeat(self, db: AsyncSession, run_id: uuid.UUID, *, worker_id: str) -> bool:
        beat = await db.scalar(
            update(Run)
            .where(Run.id == run_id)
            .where(Run.worker_id == worker_id)
            .where(Run.status.in_(_values(RUNNING)))
            .values(heartbeat_at=utcnow())
            .returning(Run.cancel_requested_at)
        )
        return beat is not None

    async def cancel_requested(self, db: AsyncSession, run_id: uuid.UUID) -> bool:
        requested = await db.scalar(select(Run.cancel_requested_at).where(Run.id == run_id))
        return requested is not None

    async def finish(
        self,
        db: AsyncSession,
        outbox: Outbox,
        run_id: uuid.UUID,
        status: RunStatus,
        category: FailureCategory | None,
        *,
        message: str | None = None,
        only_from: Iterable[RunStatus] = ACTIVE,
        worker_id: str | None = None,
        values: dict[str, Any] | None = None,
    ) -> bool:
        """End a run (with its last two events). False if it was not in ``only_from``."""
        if status not in TERMINAL:
            raise ValueError(f"{status} is not terminal")
        allowed = CATEGORIES[status]
        if (category is None) != (not allowed) or (
            category is not None and category not in allowed
        ):
            raise ValueError(f"{status} cannot end with category {category}")
        # Serialize the last poll with the terminal update. Cancellation may have arrived
        # after the executor checked, including during the final evaluation or worker shutdown.
        pending = (
            await db.execute(
                select(Run.cancel_requested_at, Run.error_message)
                .where(Run.id == run_id)
                .with_for_update()
            )
        ).one_or_none()
        if pending and pending.cancel_requested_at:
            message = pending.error_message or "Cancelled by a member."
            status, category = RunStatus.CANCELLED, FailureCategory.CANCELLED
        stmt = (
            update(Run)
            .where(Run.id == run_id)
            .where(Run.status.in_(_values(only_from)))
            .values(
                status=status.value,
                failure_category=category.value if category else None,
                error_message=message,
                finished_at=utcnow(),
                current_scenario=None,
                scenario_started_at=None,
                last_event_seq=Run.last_event_seq + 2,
                **(values or {}),
            )
            .returning(Run.last_event_seq)
        )
        if worker_id is not None:
            stmt = stmt.where(Run.worker_id == worker_id)
        last = await db.scalar(stmt)
        if last is None:
            return False
        events.write(
            db,
            outbox,
            run_id,
            last - 1,
            [
                (EventType.STAGE_CHANGED, {"status": status.value}),
                (
                    EventType.COMPLETED,
                    {
                        "status": status.value,
                        "failure_category": category.value if category else None,
                    },
                ),
            ],
        )
        return True

    # --- maintenance --------------------------------------------------------------------------

    async def stale_queued(
        self, db: AsyncSession, *, older_than: timedelta
    ) -> list[tuple[uuid.UUID, str]]:
        """Queued runs (and lanes) enqueued long ago; marks them re-enqueued now."""
        cutoff = utcnow() - older_than
        rows = await db.execute(
            update(Run)
            .where(Run.status == RunStatus.QUEUED.value)
            .where(Run.enqueued_at < cutoff)
            .values(enqueued_at=utcnow())
            .returning(Run.id, Run.lane)
        )
        return [(run_id, lane) for run_id, lane in rows]

    async def lost_runs(self, db: AsyncSession, *, heartbeat_timeout: timedelta) -> list[uuid.UUID]:
        """Running runs whose worker stopped beating, or that are well past their limit."""
        now = utcnow()
        stale: ColumnElement[bool] = Run.heartbeat_at < now - heartbeat_timeout
        overdue: ColumnElement[bool] = (
            Run.started_at + func.make_interval(0, 0, 0, 0, 0, 0, Run.time_limit_seconds)
            < now - heartbeat_timeout
        )
        rows = await db.scalars(
            select(Run.id).where(Run.status.in_(_values(RUNNING))).where(stale | overdue)
        )
        return list(rows)

    async def statuses(
        self, db: AsyncSession, run_ids: Iterable[uuid.UUID]
    ) -> dict[uuid.UUID, tuple[str, str | None]]:
        ids = list(run_ids)
        if not ids:
            return {}
        rows = await db.execute(select(Run.id, Run.status, Run.worker_id).where(Run.id.in_(ids)))
        return {row.id: (row.status, row.worker_id) for row in rows}


async def admit(db: AsyncSession, organization_id: uuid.UUID, agent: bool) -> None:
    await require_active(db, organization_id)
    if await db.scalar(select(RunIntake.paused).where(RunIntake.id == 1)):
        raise RunsPausedError()
    if agent:
        await require_ai(db)
