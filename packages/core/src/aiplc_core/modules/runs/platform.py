"""Status projections and control of intake and cancellation, never verdicts."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from aiplc_core.kernel.errors import NotFoundError
from aiplc_core.kernel.pagination import Page, decode_cursor, page_of
from aiplc_core.modules.audit import StaffActor, StaffEvent

from .events import Outbox
from .models import (
    AssertionResultRow,
    FailureCategory,
    Run,
    RunIntake,
    RunLane,
    RunMode,
    RunStatus,
    VerificationLevel,
)
from .service import RunService


class RunInfo(BaseModel):
    id: UUID
    organization_id: UUID
    project_id: UUID
    mode: RunMode
    lane: RunLane
    status: RunStatus
    failure_category: FailureCategory | None
    worker_id: str | None
    enqueued_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    cancel_requested_at: datetime | None
    plant_version: str
    verification_level: VerificationLevel


# Keep plans, compiler output and agent configuration out of metadata queries.
_RUN_FIELDS = (
    Run.id,
    Run.organization_id,
    Run.project_id,
    Run.mode,
    Run.lane,
    Run.status,
    Run.failure_category,
    Run.worker_id,
    Run.enqueued_at,
    Run.started_at,
    Run.finished_at,
    Run.cancel_requested_at,
    Run.plant_version,
    Run.verification_level,
)


class RunMetadata(RunInfo):
    failing_assertions: list[str]
    worker_version: str | None
    simulator_version: str | None


async def listing(
    db: AsyncSession,
    actor: StaffActor,
    limit: int,
    cursor: str | None,
    status: str | None,
    organization_id: UUID | None,
    mode: str | None,
    since: datetime | None,
    until: datetime | None,
) -> Page[RunInfo]:
    actor.check()
    stmt = select(Run).options(load_only(*_RUN_FIELDS, raiseload=True))
    if status:
        stmt = stmt.where(Run.status == status)
    if organization_id:
        stmt = stmt.where(Run.organization_id == organization_id)
    if mode:
        stmt = stmt.where(Run.mode == mode)
    if since:
        stmt = stmt.where(Run.created_at >= since)
    if until:
        stmt = stmt.where(Run.created_at < until)
    if any((status, organization_id, mode, since, until)):
        actor.log(
            db, StaffEvent.VIEW, org=organization_id, search=f"runs {status} {mode} {since} {until}"
        )
    if after := decode_cursor(cursor):
        stmt = stmt.where(Run.id < after)
    rows = await db.scalars(stmt.order_by(Run.id.desc()).limit(limit + 1))
    return page_of(
        [RunInfo.model_validate(r, from_attributes=True) for r in rows], limit, lambda x: x.id
    )


async def detail(db: AsyncSession, actor: StaffActor, key: UUID) -> RunMetadata:
    actor.check()
    r = await db.get(Run, key, options=[load_only(*_RUN_FIELDS, Run.provenance, raiseload=True)])
    if not r:
        raise NotFoundError()
    failed = await db.scalars(
        select(AssertionResultRow.assertion_id)
        .where(AssertionResultRow.run_id == key, AssertionResultRow.status == "failed")
        .distinct()
    )
    return RunMetadata(
        **RunInfo.model_validate(r, from_attributes=True).model_dump(),
        failing_assertions=list(failed),
        worker_version=r.provenance.get("worker_version"),
        simulator_version=r.provenance.get("simulator_version"),
    )


async def counts(
    db: AsyncSession, actor: StaffActor, *, since: datetime | None = None, org: UUID | None = None
) -> dict[str, int]:
    actor.check()
    stmt = select(Run.status, func.count()).group_by(Run.status)
    if since:
        stmt = stmt.where(Run.created_at >= since)
    if org:
        stmt = stmt.where(Run.organization_id == org)
    return {s: n for s, n in await db.execute(stmt)}


async def queue(db: AsyncSession, actor: StaffActor) -> tuple[int, datetime | None]:
    actor.check()
    n, old = (
        await db.execute(
            select(func.count(), func.min(Run.enqueued_at)).where(Run.status == "queued")
        )
    ).one()
    return n, old


async def paused(db: AsyncSession, actor: StaffActor) -> bool:
    actor.check()
    return bool(await db.scalar(select(RunIntake.paused).where(RunIntake.id == 1)))


async def set_paused(db: AsyncSession, actor: StaffActor, value: bool) -> None:
    event = StaffEvent.RUNS_OFF if value else StaffEvent.RUNS_ON
    actor.check(event)
    stmt = insert(RunIntake).values(id=1, paused=value)
    await db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_={"paused": value}))
    actor.log(db, event)


async def cancel_queued(
    db: AsyncSession, actor: StaffActor, org: UUID, service: RunService, outbox: Outbox
) -> None:
    actor.check(StaffEvent.FREEZE)
    ids = await db.scalars(
        select(Run.id).where(Run.organization_id == org, Run.status == "queued").with_for_update()
    )
    for key in ids:
        await service.finish(
            db,
            outbox,
            key,
            RunStatus.CANCELLED,
            FailureCategory.CANCELLED,
            only_from=(RunStatus.QUEUED,),
            message="Organisation suspended.",
        )


async def cancel(
    db: AsyncSession, actor: StaffActor, key: UUID, service: RunService, outbox: Outbox
) -> None:
    actor.check(StaffEvent.STOP)
    r = await db.get(Run, key)
    if not r or not actor.user_id:
        raise NotFoundError()
    await service.cancel(
        db,
        outbox,
        actor.meta,
        organization_id=r.organization_id,
        user_id=actor.user_id,
        run_id=key,
        staff=True,
    )
    actor.log(db, StaffEvent.STOP, org=r.organization_id, target=str(key))
