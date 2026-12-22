"""Serialise reservations, never hold a database lock across a network call."""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.db.base import utcnow

from .models import Budget, Charge


class BudgetError(Exception):
    pass


def micros(amount: float) -> int:
    return int(Decimal(str(amount)) * 1_000_000)


async def spent(db: AsyncSession, user: uuid.UUID | None) -> int:
    stmt = select(func.sum(func.coalesce(Charge.cost, Charge.reserved))).where(
        Charge.month == utcnow().date().replace(day=1)
    )
    if user is not None:
        stmt = stmt.where(Charge.user_id == user)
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
    ) -> uuid.UUID:
        settings = self.kernel.settings
        async with self.kernel.session_factory.begin() as db:
            await db.execute(
                insert(Budget)
                .values(
                    id=1,
                    paused=False,
                    limit_usd_micros=micros(settings.ai_global_monthly_budget_usd),
                )
                .on_conflict_do_nothing()
            )
            budget = (
                await db.scalars(select(Budget).where(Budget.id == 1).with_for_update())
            ).one()
            if budget.paused:
                raise BudgetError("ai_paused")
            if maximum + await spent(db, None) > budget.limit_usd_micros or maximum + await spent(
                db, user
            ) > micros(settings.ai_monthly_budget_usd):
                raise BudgetError("budget_exhausted")
            entry = Charge(
                month=utcnow().date().replace(day=1),
                organization_id=org,
                user_id=user,
                run_id=run,
                conversation_id=conversation,
                provider=provider,
                model=model,
                reserved=maximum,
            )
            db.add(entry)
            await db.flush()
            return entry.id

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
