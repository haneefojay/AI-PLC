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
from aiplc_core.kernel.jobs import TaskiqJobQueue, create_redis_queue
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

    async def startup(self) -> None:
        try:
            await self.queue.startup()
        except Exception as exc:  # Redis down: /health still answers; /ready reports it
            log.error("queue.startup_failed", error=type(exc).__name__)

    async def shutdown(self) -> None:
        try:
            await self.queue.shutdown()
        finally:
            await self.redis.aclose()
            await self.engine.dispose()


def build_kernel(settings: Settings, *, queue: TaskiqJobQueue | None = None) -> Kernel:
    """Build the kernel. Without ``queue`` a Redis queue is created; its jobs are registered by
    the composition root that builds the kernel."""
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
    )


def register_kernel_jobs(queue: TaskiqJobQueue) -> None:
    """The kernel's own jobs: sending queued email (``email.send``)."""
    queue.register(SEND_EMAIL, send_email)
