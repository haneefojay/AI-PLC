"""Unit of work: one database session plus jobs to enqueue once it commits (ADR-0015 rule 4).

Postgres is the source of truth. A service adds jobs with ``enqueue_after_commit``; they reach
the queue only after ``commit`` succeeds. A failed enqueue after a commit is logged, not raised:
the work is recoverable (users can ask for a new email; B4 sweeps runs stuck in ``queued``).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.jobs import JobQueue
from aiplc_core.kernel.logging import get_logger

log = get_logger("aiplc.uow")


@dataclass
class UnitOfWork:
    session: AsyncSession
    queue: JobQueue
    _pending: list[tuple[str, dict[str, Any]]] = field(
        default_factory=list[tuple[str, dict[str, Any]]]
    )

    def enqueue_after_commit(self, job: str, payload: dict[str, Any]) -> None:
        self._pending.append((job, payload))

    async def commit(self) -> None:
        await self.session.commit()
        pending, self._pending = self._pending, []
        for job, payload in pending:
            try:
                await self.queue.enqueue(job, payload)
            except Exception as exc:  # the transaction is committed; do not fail the request
                log.error("uow.enqueue_failed", job=job, error=type(exc).__name__)

    async def rollback(self) -> None:
        self._pending.clear()
        await self.session.rollback()
