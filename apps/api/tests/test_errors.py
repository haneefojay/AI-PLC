"""Every error path must produce the canonical envelope (docs/specs/api-conventions.md §3)."""

from typing import Any

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from aiplc_api.main import MAX_BODY_BYTES, create_app
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.errors import ConflictError, NotFoundError, RateLimitedError


class Payload(BaseModel):
    name: str
    secret: int


def build_app() -> FastAPI:
    app = create_app(Settings(_env_file=None))  # type: ignore[call-arg]
    router = APIRouter(max_body_size=MAX_BODY_BYTES)

    @router.post("/_test/validate")
    async def validate(payload: Payload) -> dict[str, str]:  # pyright: ignore[reportUnusedFunction]
        return {"name": payload.name}

    @router.get("/_test/not-found")
    async def not_found() -> None:  # pyright: ignore[reportUnusedFunction]
        raise NotFoundError("Project not found.")

    @router.get("/_test/conflict")
    async def conflict() -> None:  # pyright: ignore[reportUnusedFunction]
        raise ConflictError(details=[{"state": "passed"}])

    @router.get("/_test/rate-limited")
    async def rate_limited() -> None:  # pyright: ignore[reportUnusedFunction]
        raise RateLimitedError(retry_after_seconds=30)

    @router.get("/_test/crash")
    async def crash() -> None:  # pyright: ignore[reportUnusedFunction]
        raise RuntimeError("database password is hunter2")

    app.include_router(router)
    return app


@pytest.fixture
def client() -> TestClient:
    return TestClient(
        build_app(), raise_server_exceptions=False, headers={"Origin": "http://localhost:3000"}
    )


def assert_envelope(response: Any, status: int, code: str, *, retryable: bool) -> dict[str, Any]:
    assert response.status_code == status
    body = response.json()
    assert set(body) == {"error"}
    error = body["error"]
    assert set(error) == {"code", "message", "retryable", "request_id", "details"}
    assert error["code"] == code
    assert error["retryable"] is retryable
    assert error["message"]
    assert error["request_id"] == response.headers["X-Request-ID"]
    return error


def test_unknown_route_is_not_found(client: TestClient) -> None:
    assert_envelope(client.get("/v1/nothing-here"), 404, "not_found", retryable=False)


def test_wrong_method(client: TestClient) -> None:
    assert_envelope(client.delete("/health"), 405, "method_not_allowed", retryable=False)


def test_oversized_body(client: TestClient) -> None:
    response = client.post("/_test/validate", content=b"x" * (MAX_BODY_BYTES + 1))
    assert_envelope(response, 413, "payload_too_large", retryable=False)


def test_real_routes_carry_the_body_limit(client: TestClient) -> None:
    # Guards against a router being included without the limit (see main.build_api_router).
    response = client.request("GET", "/health", content=b"x" * (MAX_BODY_BYTES + 1))
    assert_envelope(response, 413, "payload_too_large", retryable=False)


def test_validation_error_lists_problems_without_echoing_input(client: TestClient) -> None:
    response = client.post("/_test/validate", json={"secret": "do-not-echo-me"})
    error = assert_envelope(response, 422, "validation_error", retryable=False)
    locations = {tuple(d["location"]) for d in error["details"]}
    assert ("body", "name") in locations
    assert ("body", "secret") in locations
    assert "do-not-echo-me" not in response.text
    assert all(set(d) == {"location", "message", "type"} for d in error["details"])


def test_domain_error_keeps_its_message(client: TestClient) -> None:
    error = assert_envelope(client.get("/_test/not-found"), 404, "not_found", retryable=False)
    assert error["message"] == "Project not found."


def test_domain_error_details(client: TestClient) -> None:
    error = assert_envelope(client.get("/_test/conflict"), 409, "conflict", retryable=False)
    assert error["details"] == [{"state": "passed"}]


def test_rate_limited_sets_retry_after(client: TestClient) -> None:
    response = client.get("/_test/rate-limited")
    assert_envelope(response, 429, "rate_limited", retryable=True)
    assert response.headers["Retry-After"] == "30"


def test_unhandled_error_hides_internals(client: TestClient) -> None:
    response = client.get("/_test/crash", headers={"X-Request-ID": "trace-me-12345"})
    error = assert_envelope(response, 500, "internal_error", retryable=True)
    assert "hunter2" not in response.text
    assert "Traceback" not in response.text
    assert error["request_id"] == "trace-me-12345"


def test_error_schema_is_documented_in_openapi(client: TestClient) -> None:
    spec = client.get("/openapi.json").json()
    assert "ErrorResponse" in spec["components"]["schemas"]
    health = spec["paths"]["/health"]["get"]["responses"]
    assert health["default"]["content"]["application/json"]["schema"]["$ref"].endswith(
        "/ErrorResponse"
    )
