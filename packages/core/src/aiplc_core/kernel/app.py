"""The kernel: one process's long-lived infrastructure, built once and closed at shutdown.

Both composition roots (the API and the worker) build it, then build the modules on top of it.
Connections open lazily, so building the kernel needs neither Postgres nor Redis.
"""

from __future__ import annotations

from dataclasses import dataclass

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import SecretBox
from aiplc_core.kernel.db import create_engine, create_session_factory
from aiplc_core.kernel.jobs import (
    QueueRouter,
    TaskiqJobQueue,
    create_long_run_queue,
    create_redis_queue,
    create_run_queue,
)
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.mail.job import SEND_EMAIL, send_email
from aiplc_core.kernel.ratelimit import RateLimiter

log = get_logger("aiplc.api.services")


@dataclass
class Kernel:
    settings: Settings
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]
    redis: Redis
    limiter: RateLimiter
    queue: TaskiqJobQueue
    box: SecretBox
    # Verification runs (ADR-0016 section 3). In tests this is the same queue as ``queue``.
    run_queue: TaskiqJobQueue
    # Long runs (ADR-0020). In tests this is the same queue as ``run_queue``.
    long_run_queue: TaskiqJobQueue

    @property
    def jobs(self) -> QueueRouter:
        """Enqueue any registered job; units of work enqueue through this."""
        return QueueRouter(self.queue, self.run_queue, self.long_run_queue)

    def _queues(self) -> list[TaskiqJobQueue]:
        return list(dict.fromkeys([self.queue, self.run_queue, self.long_run_queue]))

    async def startup(self) -> None:
        for queue in self._queues():
            try:
                await queue.startup()
            except Exception as exc:  # Redis down: /health still answers; /ready reports it
                log.error("queue.startup_failed", error=type(exc).__name__)

    async def shutdown(self) -> None:
        try:
            for queue in self._queues():
                await queue.shutdown()
        finally:
            await self.redis.aclose()
            await self.engine.dispose()


def build_kernel(
    settings: Settings,
    *,
    queue: TaskiqJobQueue | None = None,
    run_queue: TaskiqJobQueue | None = None,
) -> Kernel:
    """Build the kernel. Without ``queue`` the Redis queues are created; their jobs are
    registered by the composition root that builds the kernel. Given only ``queue`` (tests),
    runs use it too."""
    runs = run_queue if run_queue is not None else queue
    engine = create_engine(settings)
    redis: Redis = Redis.from_url(settings.redis_url)  # pyright: ignore[reportUnknownMemberType]
    return Kernel(
        settings=settings,
        engine=engine,
        session_factory=create_session_factory(engine),
        redis=redis,
        limiter=RateLimiter(redis),
        queue=queue if queue is not None else create_redis_queue(settings),
        box=SecretBox.from_settings(settings),
        run_queue=runs if runs is not None else create_run_queue(settings),
        long_run_queue=runs if runs is not None else create_long_run_queue(settings),
    )


def register_kernel_jobs(queue: TaskiqJobQueue) -> None:
    """The kernel's own jobs: sending queued email (``email.send``)."""
    queue.register(SEND_EMAIL, send_email)
