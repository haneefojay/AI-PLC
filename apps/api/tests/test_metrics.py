"""Synthetic reports and local-only operating metrics."""

import json
from pathlib import Path

from pydantic import SecretStr
from sentry_sdk.envelope import Envelope
from sentry_sdk.transport import Transport

from aiplc_api.metrics import LocalMetrics
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.telemetry import configure_errors, report_failure

from .conftest import Harness


def test_no_request_or_error_content() -> None:
    captured: list[Envelope] = []

    class Sink(Transport):
        def capture_envelope(self, envelope: Envelope) -> None:
            captured.append(envelope)

    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    try:
        settings.sentry_dsn = SecretStr("https://test@example.invalid/1")
        configure_errors(settings, Sink())
        report_failure("worker.dead_letter", RuntimeError("private program"))
        payload = json.dumps(captured[0].get_event(), default=str)
        assert "worker.dead_letter" in payload and "RuntimeError" in payload
        assert "private program" not in payload and "example.invalid" not in payload
    finally:
        settings.sentry_dsn = None
        configure_errors(settings)


def test_local_metrics(harness: Harness, tmp_path: Path) -> None:
    harness.user("private@example.com")
    portal = harness.main.portal
    assert portal
    metrics = LocalMetrics()
    portal.call(metrics.collect, harness.app.state.kernel, tmp_path)
    data = (tmp_path / "api.prom").read_text()
    assert "zl_queue_depth 0.0" in data and "zl_worker_available 0.0" in data
    assert "zl_monthly_usd" in data and "zl_request_seconds" in data
    assert "private@example.com" not in data
