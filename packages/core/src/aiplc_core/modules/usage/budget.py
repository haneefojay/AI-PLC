"""Serialise reservations, never hold a database lock across a network call."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import AiPausedError

from .models import Budget, Charge


class BudgetError(Exception):
    pass


@dataclass(frozen=True)
class Ceiling:
    """The most one benchmark run may spend in all, on top of the monthly ceilings."""

    benchmark: uuid.UUID
    limit_usd_micros: int
    peer: uuid.UUID | None = None


def micros(amount: float) -> int:
    return int(Decimal(str(amount)) * 1_000_000)


async def spent(db: AsyncSession, user: uuid.UUID | None) -> int:
    stmt = select(func.sum(func.coalesce(Charge.cost, Charge.reserved))).where(
        Charge.month == utcnow().date().replace(day=1)
    )
    if user is not None:
        stmt = stmt.where(Charge.user_id == user)
    return int(await db.scalar(stmt) or 0)


async def spent_on_benchmark(
    db: AsyncSession, benchmark: uuid.UUID, peer: uuid.UUID | None = None
) -> int:
    """All its charges, whatever the month; a charge that was never settled counts in full."""
    stmt = select(func.sum(func.coalesce(Charge.cost, Charge.reserved))).where(
        Charge.benchmark_id.in_([benchmark, peer] if peer else [benchmark])
    )
    return int(await db.scalar(stmt) or 0)


class BudgetGuard:
    def __init__(self, kernel: Kernel):
        self.kernel = kernel

    async def summary(self, db: AsyncSession, user: uuid.UUID) -> dict[str, float]:
        used = await spent(db, user) / 1_000_000
        limit = self.kernel.settings.ai_monthly_budget_usd
        return {"used_usd": used, "limit_usd": limit, "remaining_usd": max(0, limit - used)}

    async def reserve(
        self,
        *,
        user: uuid.UUID,
        org: uuid.UUID,
        run: uuid.UUID | None,
        conversation: uuid.UUID | None,
        provider: str,
        model: str,
        maximum: int,
        ceiling: Ceiling | None = None,
    ) -> uuid.UUID:
        settings = self.kernel.settings
        async with self.kernel.session_factory.begin() as db:
            # A call that can cost nothing (the scripted model at price 0) does not store the
            # ceiling, so the one in force when a paid model is first used is the one kept.
            if maximum > 0:
                await db.execute(
                    insert(Budget)
                    .values(
                        id=1,
                        paused=False,
                        limit_usd_micros=micros(settings.ai_global_monthly_budget_usd),
                    )
                    .on_conflict_do_nothing()
                )
            budget = await db.scalar(select(Budget).where(Budget.id == 1).with_for_update())
            if budget is not None and budget.paused:
                raise BudgetError("ai_paused")
            overall = (
                budget.limit_usd_micros
                if budget is not None
                else micros(settings.ai_global_monthly_budget_usd)
            )
            if maximum + await spent(db, None) > overall or maximum + await spent(
                db, user
            ) > micros(settings.ai_monthly_budget_usd):
                raise BudgetError("budget_exhausted")
            if ceiling is not None:
                already = await spent_on_benchmark(db, ceiling.benchmark, ceiling.peer)
                if maximum + already > ceiling.limit_usd_micros:
                    raise BudgetError("budget_exhausted")
            entry = Charge(
                month=utcnow().date().replace(day=1),
                organization_id=org,
                user_id=user,
                run_id=run,
                conversation_id=conversation,
                benchmark_id=ceiling.benchmark if ceiling else None,
                provider=provider,
                model=model,
                reserved=maximum,
            )
            db.add(entry)
            await db.flush()
            return entry.id

    async def headroom(self, db: AsyncSession, user: uuid.UUID) -> int:
        """What the monthly ceilings still allow this user, in millionths of USD."""
        settings = self.kernel.settings
        budget = await db.get(Budget, 1)
        if budget is not None and budget.paused:
            return 0
        overall = (
            budget.limit_usd_micros
            if budget is not None
            else micros(settings.ai_global_monthly_budget_usd)
        )
        return min(
            overall - await spent(db, None),
            micros(settings.ai_monthly_budget_usd) - await spent(db, user),
        )

    async def settle(self, key: uuid.UUID, inputs: int, outputs: int, cost: int) -> None:
        async with self.kernel.session_factory.begin() as db:
            await db.execute(
                update(Charge)
                .where(Charge.id == key, Charge.cost.is_(None))
                .values(input_tokens=inputs, output_tokens=outputs, cost=cost)
            )

    async def entries(self, db: AsyncSession, run: uuid.UUID) -> list[dict[str, Any]]:
        charges = await db.scalars(select(Charge).where(Charge.run_id == run).order_by(Charge.id))
        return [
            dict(
                provider=c.provider,
                model=c.model,
                input_tokens=c.input_tokens,
                output_tokens=c.output_tokens,
                cost_usd=None if c.cost is None else c.cost / 1_000_000,
                reserved_usd=c.reserved / 1_000_000,
            )
            for c in charges
        ]


async def require_ai(db: AsyncSession) -> None:
    if await db.scalar(select(Budget.paused).where(Budget.id == 1)):
        raise AiPausedError()
