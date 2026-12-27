"""The worker's job queue: the broker Taskiq loads in each worker process.

The worker is assembled like the API (ADR-0017 rule 9): it builds the kernel, calls
``build_modules(kernel)`` and registers every job through ``aiplc_core.modules.register_jobs`` (the
API registers the same jobs to enqueue them). Importing the modules also registers their tables
and email templates. Connections open lazily; the job context is set when a worker process starts,
and the connections close when it stops.
"""

from __future__ import annotations

import asyncio
from contextlib import suppress
from dataclasses import dataclass

from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.logging import configure_logging, get_logger
from aiplc_core.kernel.mail.job import EmailJobContext
from aiplc_core.kernel.mail.sender import SmtpMailSender
from aiplc_core.kernel.telemetry import configure_errors
from aiplc_core.modules import build_modules, register_jobs
from aiplc_core.modules.agent import AgentService
from aiplc_core.modules.identity import monitor_deletions, monitor_recovery

settings = get_settings()
configure_logging(settings.log_level, json=settings.is_production)
configure_errors(settings)
log = get_logger("aiplc.worker")

kernel = build_kernel(settings)
register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
# The modules' services, with their hooks wired; jobs that need them read them from here.
modules = build_modules(kernel)
queue = kernel.queue
broker = queue.broker


@dataclass(frozen=True)
class WorkerContext(EmailJobContext):
    agent: AgentService


recovery_task: asyncio.Task[None] | None = None
deletion_task: asyncio.Task[None] | None = None


async def _startup() -> None:
    global recovery_task, deletion_task
    queue.set_context(
        WorkerContext(
            agent=modules.agent,
            session_factory=kernel.session_factory,
            box=kernel.box,
            sender=SmtpMailSender(settings),
        )
    )
    recovery_task = asyncio.create_task(monitor_recovery(kernel, modules.identity))
    deletion_task = asyncio.create_task(monitor_deletions(kernel, modules.identity))
    log.info("worker.ready", env=settings.env.value)


async def _shutdown() -> None:
    if deletion_task:
        deletion_task.cancel()
        with suppress(asyncio.CancelledError):
            await deletion_task
    if recovery_task:
        recovery_task.cancel()
        with suppress(asyncio.CancelledError):
            await recovery_task
    # Taskiq starts and stops the broker itself, so only the kernel's connections are closed here.
    await kernel.redis.aclose()
    await kernel.engine.dispose()
    log.info("worker.stopped")


queue.on_worker_startup(_startup)
queue.on_worker_shutdown(_shutdown)
