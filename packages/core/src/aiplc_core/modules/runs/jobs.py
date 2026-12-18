"""The runs module's job: ``runs.execute`` on the run stream (ADR-0016 section 3).

The run worker sets the job context to a ``RunJobContext``. A run job is never retried: a
failure ends the run ``error``, and a redelivered message is dropped by the claim.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any, Protocol

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.jobs import JobSpec, TaskiqJobQueue
from aiplc_core.modules.runs.service import EXECUTE_JOB

#: Taskiq's own time limit sits past the run's, so the executor always ends the run itself.
JOB_TIMEOUT_MARGIN_SECONDS = 120


class Executor(Protocol):
    async def execute(self, run_id: uuid.UUID) -> None: ...


@dataclass(frozen=True)
class RunJobContext:
    executor: Executor


def execute_spec(settings: Settings) -> JobSpec:
    return JobSpec(
        name=EXECUTE_JOB,
        timeout_seconds=settings.run_time_limit_max_seconds + JOB_TIMEOUT_MARGIN_SECONDS,
        max_attempts=1,
    )


async def execute_run(payload: dict[str, Any], context: RunJobContext) -> None:
    await context.executor.execute(uuid.UUID(str(payload["run_id"])))


def register_run_jobs(queue: TaskiqJobQueue, settings: Settings) -> None:
    queue.register(execute_spec(settings), execute_run)
