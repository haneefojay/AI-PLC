from fastapi.testclient import TestClient

from aiplc_api import __version__
from aiplc_api.main import create_app
from aiplc_core.config import Settings


def test_health_reports_ok_and_version() -> None:
    client = TestClient(create_app(Settings(_env_file=None)))  # type: ignore[call-arg]
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": __version__}


def test_interactive_docs_are_disabled_in_production() -> None:
    settings = Settings(_env_file=None, env="production")  # type: ignore[call-arg]
    client = TestClient(create_app(settings))
    assert client.get("/docs").status_code == 404


def test_oversized_request_body_is_rejected() -> None:
    client = TestClient(create_app(Settings(_env_file=None)))  # type: ignore[call-arg]
    response = client.post("/health", content=b"x" * 1_000_001)
    assert response.status_code == 413
