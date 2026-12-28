import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine

from aiplc_api import __version__
from aiplc_api.main import create_app
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import new_secrets_key

from .conftest import Harness, make_settings


def test_health_reports_ok_and_version() -> None:
    client = TestClient(create_app(Settings(_env_file=None)))  # type: ignore[call-arg]
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": __version__}


def test_interactive_docs_are_disabled_in_production() -> None:
    settings = Settings(_env_file=None, env="production", secrets_key=new_secrets_key())  # type: ignore[call-arg]
    client = TestClient(create_app(settings))
    assert client.get("/docs").status_code == 404


def test_local_policy_drafts_block_production_startup() -> None:
    settings = Settings(_env_file=None, env="production", secrets_key=new_secrets_key())  # type: ignore[call-arg]
    with (
        pytest.raises(RuntimeError, match="approved terms and privacy"),
        TestClient(create_app(settings)),
    ):
        pass


def test_ready_checks_postgres_and_redis(harness: Harness) -> None:
    response = harness.browser().get("/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "checks": {"database": "ok", "redis": "ok"}}


def test_ready_names_the_failing_checks(db: Engine, database_url: str, redis_url: str) -> None:
    settings = make_settings(
        "postgresql+psycopg://nobody@127.0.0.1:1/none", "redis://127.0.0.1:1/0"
    )
    with TestClient(create_app(settings)) as client:
        response = client.get("/ready")
    assert response.status_code == 503
    error = response.json()["error"]
    assert error["code"] == "service_unavailable"
    assert error["details"] == [
        {"check": "database", "status": "unavailable"},
        {"check": "redis", "status": "unavailable"},
    ]
    assert "nobody" not in response.text  # no connection details leak
