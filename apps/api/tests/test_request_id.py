import re

import pytest
from fastapi.testclient import TestClient

from aiplc_api.main import create_app
from aiplc_api.request_id import resolve_request_id
from aiplc_core.kernel.config import Settings

GENERATED = re.compile(r"^[0-9a-f]{32}$")


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app(Settings(_env_file=None)))  # type: ignore[call-arg]


def test_generates_id_when_absent(client: TestClient) -> None:
    response = client.get("/health")
    assert GENERATED.fullmatch(response.headers["X-Request-ID"])


def test_each_request_gets_its_own_id(client: TestClient) -> None:
    first = client.get("/health").headers["X-Request-ID"]
    second = client.get("/health").headers["X-Request-ID"]
    assert first != second


def test_reuses_well_formed_client_id(client: TestClient) -> None:
    response = client.get("/health", headers={"X-Request-ID": "client-abc_123.x"})
    assert response.headers["X-Request-ID"] == "client-abc_123.x"


@pytest.mark.parametrize("bad", ["short", "has space here", "x" * 129, "evil\r\nheader"])
def test_replaces_malformed_client_id(bad: str) -> None:
    assert GENERATED.fullmatch(resolve_request_id(bad))


def test_id_is_exposed_to_browsers(client: TestClient) -> None:
    response = client.get(
        "/health", headers={"Origin": "http://localhost:3000", "X-Request-ID": "browser-req-1"}
    )
    assert "x-request-id" in response.headers["access-control-expose-headers"].lower()


def test_retry_after_is_exposed_to_browsers(client: TestClient) -> None:
    response = client.get("/health", headers={"Origin": "http://localhost:3000"})
    exposed = response.headers["access-control-expose-headers"].lower()
    assert "retry-after" in exposed
