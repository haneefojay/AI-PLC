"""Optional private error reporting. No automatic request or exception capture."""

from sentry_sdk import Client
from sentry_sdk.transport import Transport

from .config import Settings

_client: Client | None = None


def configure_errors(settings: Settings, transport: Transport | None = None) -> None:
    global _client
    if settings.sentry_dsn is None:
        _client = None
        return
    _client = Client(
        dsn=settings.sentry_dsn.get_secret_value(),
        transport=transport,
        default_integrations=False,
        auto_enabling_integrations=False,
        include_local_variables=False,
        auto_session_tracking=False,
        send_client_reports=False,
        environment=settings.env.value,
    )


def report_failure(area: str, exc: BaseException) -> None:
    if _client is not None:
        _client.capture_event(
            {"level": "error", "message": area, "tags": {"error_type": type(exc).__name__}}
        )
