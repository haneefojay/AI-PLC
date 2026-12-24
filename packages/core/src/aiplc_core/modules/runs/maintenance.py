"""Run maintenance, every minute inside each run worker (ADR-0016 section 3).

Each step is idempotent, so several run workers can run them at once:

- ``sweep_queued`` re-enqueues runs that have waited in ``queued`` long after their message
  was sent (a lost enqueue after commit). A duplicate message is harmless: the claim drops it.
- ``expire_lost`` ends runs whose worker stopped beating, or that are far past their limit,
  ``error``/``worker_lost``. They are never executed again.
- ``reap_sandboxes`` removes sandbox containers whose run has finished or is gone, or that
  belong to an earlier attempt or to another run of this worker.
- Expired idempotency records are deleted.
"""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from datetime import timedelta

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from aiplc_core.kernel import idempotency
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules.runs.events import Outbox
from aiplc_core.modules.runs.models import ACTIVE, FailureCategory, RunStatus
from aiplc_core.modules.runs.sandbox import SandboxManager
from aiplc_core.modules.runs.service import RunService, execute_job

log = get_logger("aiplc.runs.maintenance")

INTERVAL_SECONDS = 60
#: A queued run whose message is older than this is enqueued again.
REENQUEUE_AFTER = timedelta(minutes=10)
WORKER_LOST_MESSAGE = "The run worker stopped responding during the run."

Enqueue = Callable[[str, dict[str, str]], Awaitable[None]]


async def sweep_queued(
    sessions: async_sessionmaker[AsyncSession], runs: RunService, enqueue: Enqueue
) -> int:
    async with sessions() as db:
        stale = await runs.stale_queued(db, older_than=REENQUEUE_AFTER)
        await db.commit()
    for run_id, lane in stale:
        await enqueue(execute_job(lane), {"run_id": str(run_id)})
    if stale:
        log.warning("runs.requeued", count=len(stale))
    return len(stale)


async def expire_lost(
    sessions: async_sessionmaker[AsyncSession],
    redis: Redis,
    runs: RunService,
    *,
    heartbeat_timeout: timedelta,
) -> int:
    async with sessions() as db:
        lost = await runs.lost_runs(db, heartbeat_timeout=heartbeat_timeout)
    expired = 0
    for run_id in lost:
        outbox = Outbox()
        async with sessions() as db:
            ok = await runs.finish(
                db,
                outbox,
                run_id,
                RunStatus.ERROR,
                FailureCategory.WORKER_LOST,
                message=WORKER_LOST_MESSAGE,
                only_from=[s for s in ACTIVE if s is not RunStatus.QUEUED],
            )
            await db.commit()
        await outbox.publish(redis)
        if ok:
            expired += 1
            log.warning("run.worker_lost", run_id=str(run_id))
    return expired


async def reap_sandboxes(
    sessions: async_sessionmaker[AsyncSession],
    runs: RunService,
    sandboxes: SandboxManager,
    *,
    worker_id: str,
    current_run: uuid.UUID | None,
) -> int:
    containers = await sandboxes.labelled()
    if not containers:
        return 0
    ids: set[uuid.UUID] = set()
    for _, run_label, _ in containers:
        try:
            ids.add(uuid.UUID(run_label))
        except ValueError:
            continue
    async with sessions() as db:
        statuses = await runs.statuses(db, ids)
    remove: list[str] = []
    for container_id, run_label, worker_label in containers:
        try:
            run_id = uuid.UUID(run_label)
        except ValueError:
            remove.append(container_id)
            continue
        status, run_worker = statuses.get(run_id, (None, None))
        if status is None or RunStatus(status).terminal:
            remove.append(container_id)
        elif run_worker != worker_label:
            remove.append(container_id)  # an earlier attempt's pair
        elif worker_label == worker_id and run_id != current_run:
            remove.append(container_id)  # this worker no longer runs it
    if remove:
        await sandboxes.remove(remove)
        log.warning("sandboxes.reaped", count=len(remove))
    return len(remove)


async def delete_expired_idempotency(sessions: async_sessionmaker[AsyncSession]) -> int:
    async with sessions() as db:
        removed = await idempotency.delete_expired(db)
        await db.commit()
    return removed
