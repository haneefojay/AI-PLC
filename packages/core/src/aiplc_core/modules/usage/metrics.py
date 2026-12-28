"""Aggregate monthly spend includes outstanding reservations."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow

from .budget import micros, spent
from .models import Budget, Charge


async def metrics(db: AsyncSession, default: float) -> dict[str, float]:
    total = await spent(db, None)
    budget = await db.get(Budget, 1)
    limit = budget.limit_usd_micros if budget else micros(default)
    cost, count = (
        await db.execute(
            select(func.sum(Charge.cost), func.count(func.distinct(Charge.run_id))).where(
                Charge.month == utcnow().date().replace(day=1),
                Charge.cost.is_not(None),
                Charge.run_id.is_not(None),
            )
        )
    ).one()
    return {
        "monthly_usd": total / 1e6,
        "budget_ratio": total / limit if limit else float("nan"),
        "cost_per_run_usd": float(cost or 0) / count / 1e6 if count else float("nan"),
    }
