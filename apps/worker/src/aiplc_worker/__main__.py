"""Worker entry points (ADR-0015, ADR-0016).

- ``uv run python -m aiplc_worker`` (``make worker``): the job worker on ``aiplc:jobs``
  (email). Processes: ``AIPLC_WORKER_PROCESSES`` (default 1).
- ``uv run python -m aiplc_worker runs`` (``make run-worker``): the run worker on
  ``aiplc:runs``, one run at a time per process, with the Docker socket. Processes:
  ``AIPLC_RUN_WORKER_PROCESSES`` (default 1).
- ``uv run python -m aiplc_worker long-runs``: the same for long runs on real process times, on
  ``aiplc:long-runs`` (ADR-0020). Processes: ``AIPLC_LONG_RUN_WORKER_PROCESSES`` (default 1).
- ``uv run python -m aiplc_worker site`` (``make site-worker``): deploys to the controller at the
  rig, on the machine at the rig only (ADR-0021). ``site-check`` says what is not ready there,
  and ``site-link-test`` tries the link to the I/O board (docs/guides/rig-serial-test.md).
"""

from __future__ import annotations

import sys

from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.jobs import run_worker
from aiplc_worker import link_test, site

BROKER = "aiplc_worker.app:broker"
RUN_BROKERS = {"runs": "aiplc_worker.runs:broker", "long-runs": "aiplc_worker.long_runs:broker"}


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if args == ["site"]:
        return site.serve()
    if args == ["site-check"]:
        return site.check()
    if args[:1] == ["site-link-test"]:
        return link_test.main(args[1:])
    settings = get_settings()
    if len(args) == 1 and args[0] in RUN_BROKERS:
        long = args[0] == "long-runs"
        return run_worker(
            RUN_BROKERS[args[0]],
            workers=settings.long_run_worker_processes if long else settings.run_worker_processes,
            max_async_tasks=1,
            shutdown_timeout=settings.run_shutdown_grace_seconds + 60,
            wait_tasks_timeout=settings.run_shutdown_grace_seconds,
        )
    if args:
        print(
            "usage: python -m aiplc_worker [runs | long-runs | site | site-check | site-link-test]",
            file=sys.stderr,
        )
        return 2
    return run_worker(BROKER, workers=settings.worker_processes)


if __name__ == "__main__":
    raise SystemExit(main())
