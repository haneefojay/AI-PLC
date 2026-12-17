"""Worker entry point: ``uv run python -m aiplc_worker``.

The job queue library is chosen in ADR-0007; until then the worker only starts,
logs its configuration and exits, so the process wiring can be tested.
"""

from __future__ import annotations

from aiplc_core.config import get_settings
from aiplc_core.logging import configure_logging, get_logger


def main() -> int:
    settings = get_settings()
    configure_logging(settings.log_level, json=settings.is_production)
    log = get_logger("aiplc.worker")
    log.info("worker.start", env=settings.env.value, redis_url=settings.redis_url)
    log.warning("worker.queue_not_configured", detail="see docs/adr/0007")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
