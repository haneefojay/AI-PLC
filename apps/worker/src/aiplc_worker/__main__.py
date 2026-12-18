"""Worker entry points (ADR-0015, ADR-0016).

- ``uv run python -m aiplc_worker`` (``make worker``): the job worker on ``aiplc:jobs``
  (email). Processes: ``AIPLC_WORKER_PROCESSES`` (default 1).
- ``uv run python -m aiplc_worker runs`` (``make run-worker``): the run worker on
  ``aiplc:runs``, one run at a time per process, with the Docker socket. Processes:
  ``AIPLC_RUN_WORKER_PROCESSES`` (default 1).
"""

from __future__ import annotations

import sys

from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.jobs import run_worker

BROKER = "aiplc_worker.app:broker"
RUN_BROKER = "aiplc_worker.runs:broker"


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    settings = get_settings()
    if args == ["runs"]:
        return run_worker(
            RUN_BROKER,
            workers=settings.run_worker_processes,
            max_async_tasks=1,
            shutdown_timeout=settings.run_shutdown_grace_seconds + 60,
            wait_tasks_timeout=settings.run_shutdown_grace_seconds,
        )
    if args:
        print("usage: python -m aiplc_worker [runs]", file=sys.stderr)
        return 2
    return run_worker(BROKER, workers=settings.worker_processes)


if __name__ == "__main__":
    raise SystemExit(main())
