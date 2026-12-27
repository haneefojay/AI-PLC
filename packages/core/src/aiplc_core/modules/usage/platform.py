"""Staff quota overrides and cost projections. Amounts are USD."""

from datetime import date
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.modules.audit import StaffActor, StaffEvent

from .budget import micros
from .models import Budget, Charge, UsageLimit
from .service import LimitScope, UsageKey, UsageService, utc_day


class Spending(BaseModel):
    day: date
    organization_id: UUID
    provider: str
    model: str
    spent_usd: float
    reserved_usd: float


class BudgetInfo(BaseModel):
    paused: bool
    monthly_usd: float
    today_usd: float
    month_usd: float


async def total(
    db: AsyncSession,
    actor: StaffActor,
    *,
    user: UUID | None = None,
    org: UUID | None = None,
    run: UUID | None = None,
    today: bool = False,
) -> float:
    actor.check()
    stmt = select(func.sum(func.coalesce(Charge.cost, Charge.reserved)))
    if run:
        stmt = stmt.where(Charge.run_id == run)
    else:
        stmt = stmt.where(Charge.month == utc_day().replace(day=1))
    if today:
        stmt = stmt.where(func.date(func.timezone("UTC", Charge.created_at)) == utc_day())
    if user:
        stmt = stmt.where(Charge.user_id == user)
    if org:
        stmt = stmt.where(Charge.organization_id == org)
    return float(await db.scalar(stmt) or 0) / 1e6


async def budget(db: AsyncSession, actor: StaffActor, default: float) -> BudgetInfo:
    actor.check()
    row = await db.get(Budget, 1)
    return BudgetInfo(
        paused=row.paused if row else False,
        monthly_usd=row.limit_usd_micros / 1e6 if row else default,
        today_usd=await total(db, actor, today=True),
        month_usd=await total(db, actor),
    )


async def report(
    db: AsyncSession, actor: StaffActor, month: date | None, org: UUID | None
) -> list[Spending]:
    actor.check()
    day = func.date(func.timezone("UTC", Charge.created_at))
    group = (day, Charge.organization_id, Charge.provider, Charge.model)
    stmt = (
        select(
            *group, func.sum(Charge.cost), func.sum(Charge.reserved).filter(Charge.cost.is_(None))
        )
        .where(Charge.month == (month or utc_day()).replace(day=1))
        .group_by(*group)
        .order_by(*group)
    )
    if org:
        stmt = stmt.where(Charge.organization_id == org)
    if org or month:
        actor.log(db, StaffEvent.VIEW, org=org, search=f"usage {month}")
    return [
        Spending(
            day=d,
            organization_id=o,
            provider=p,
            model=m,
            spent_usd=float(cost or 0) / 1e6,
            reserved_usd=float(res or 0) / 1e6,
        )
        for d, o, p, m, cost, res in await db.execute(stmt)
    ]


async def configure(
    db: AsyncSession, actor: StaffActor, monthly: float, paused: bool | None = None
) -> None:
    event = (
        StaffEvent.BUDGET if paused is None else (StaffEvent.AI_OFF if paused else StaffEvent.AI_ON)
    )
    actor.check(event)
    stmt = insert(Budget).values(id=1, limit_usd_micros=micros(monthly), paused=bool(paused))
    changes = {"limit_usd_micros": micros(monthly)} if paused is None else {"paused": paused}
    await db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_=changes))
    actor.log(db, event, target=str(monthly if paused is None else paused))


async def overrides(
    db: AsyncSession, actor: StaffActor, scope: LimitScope, uid: UUID
) -> dict[str, int]:
    actor.check()
    rows = await db.scalars(
        select(UsageLimit).where(UsageLimit.scope == scope, UsageLimit.subject_id == uid)
    )
    return {r.key: r.value for r in rows}


async def set_limit(
    db: AsyncSession,
    actor: StaffActor,
    service: UsageService,
    scope: LimitScope,
    uid: UUID,
    key: UsageKey,
    value: int | None,
) -> None:
    user = scope == LimitScope.USER
    event = StaffEvent.USER_LIMIT if user else StaffEvent.ORG_LIMIT
    actor.check(event)
    if value is None:
        await db.execute(
            delete(UsageLimit).where(
                UsageLimit.scope == scope, UsageLimit.subject_id == uid, UsageLimit.key == key
            )
        )
    else:
        await service.set_limit(
            db, key, scope=scope, subject_id=uid, value=value, reason=actor.reason
        )
    actor.log(
        db, event, user=uid if user else None, org=None if user else uid, target=f"{key}={value}"
    )
