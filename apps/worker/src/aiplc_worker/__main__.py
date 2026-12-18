"""Worker entry point: ``uv run python -m aiplc_worker`` (``make worker``).

Runs Taskiq worker processes on the Redis Streams queue (ADR-0015). Set the number of
processes with ``AIPLC_WORKER_PROCESSES`` (default 1).
"""

from __future__ import annotations

from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.jobs import run_worker

BROKER = "aiplc_worker.app:broker"


def main() -> int:
    return run_worker(BROKER, workers=get_settings().worker_processes)


if __name__ == "__main__":
    raise SystemExit(main())
