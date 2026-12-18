"""Every job the worker runs, registered the same way in the API (to enqueue) and the worker."""

from __future__ import annotations

from aiplc_core.kernel.jobs import TaskiqJobQueue
from aiplc_core.kernel.mail.job import SEND_EMAIL, send_email


def register_jobs(queue: TaskiqJobQueue) -> None:
    queue.register(SEND_EMAIL, send_email)
