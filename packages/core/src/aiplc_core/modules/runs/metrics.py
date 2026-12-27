"""Operational aggregates only. No staff interface or tenant identifiers."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow

from .models import Run, RunMode, RunStatus


async def metrics(db: AsyncSession) -> dict[str, float]:
    status = Run.status
    n, old = (
        await db.execute(
            select(func.count(), func.min(Run.enqueued_at)).where(status == RunStatus.QUEUED)
        )
    ).one()
    passed, decided, duration = (
        await db.execute(
            select(
                func.count().filter((Run.mode == RunMode.AGENT) & (status == RunStatus.PASSED)),
                func.count().filter(
                    (Run.mode == RunMode.AGENT) & status.in_([RunStatus.PASSED, RunStatus.FAILED])
                ),
                func.avg(func.extract("epoch", Run.finished_at - Run.started_at)),
            ).where(Run.finished_at.is_not(None))
        )
    ).one()
    return {
        "queue_depth": n,
        "oldest_queue_seconds": max(0, (utcnow() - old).total_seconds()) if old else 0,
        "loop_pass_ratio": passed / decided if decided else float("nan"),
        "mean_run_seconds": float(duration) if duration is not None else float("nan"),
    }
