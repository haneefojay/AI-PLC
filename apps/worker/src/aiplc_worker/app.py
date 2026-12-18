"""The worker's job queue: the broker Taskiq loads in each worker process.

Every job is registered through ``aiplc_core.registry`` (the API registers the same jobs to
enqueue them). Resources the jobs need are built when a worker process starts and closed when
it stops.
"""

from __future__ import annotations

import aiplc_core.modules  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the modules' email templates
from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.crypto import SecretBox
from aiplc_core.kernel.db.engine import create_engine, create_session_factory
from aiplc_core.kernel.jobs import create_redis_queue
from aiplc_core.kernel.logging import configure_logging, get_logger
from aiplc_core.kernel.mail.job import EmailJobContext
from aiplc_core.kernel.mail.sender import SmtpMailSender
from aiplc_core.registry import register_jobs

settings = get_settings()
configure_logging(settings.log_level, json=settings.is_production)
log = get_logger("aiplc.worker")

queue = create_redis_queue(settings)
register_jobs(queue)
broker = queue.broker

_engine = create_engine(settings)


async def _startup() -> None:
    queue.set_context(
        EmailJobContext(
            session_factory=create_session_factory(_engine),
            box=SecretBox.from_settings(settings),
            sender=SmtpMailSender(settings),
        )
    )
    log.info("worker.ready", env=settings.env.value)


async def _shutdown() -> None:
    await _engine.dispose()
    log.info("worker.stopped")


queue.on_worker_startup(_startup)
queue.on_worker_shutdown(_shutdown)
