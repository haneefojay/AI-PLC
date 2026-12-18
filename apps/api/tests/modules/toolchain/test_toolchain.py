"""toolchain.v1 (docs/specs/toolchain.md) through the HTTP layer, with a scripted sandbox."""

from collections.abc import Generator, Iterator
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine

from aiplc_api.main import MAX_BODY_BYTES, create_app
from aiplc_core.kernel.config import Settings
from aiplc_core.modules.toolchain import get_compiler_service, image_version, require_caller
from aiplc_plc.compiler import CompilerService
from aiplc_plc.sandbox import SandboxLimits, SandboxResult, SandboxUnavailableError

from ...conftest import Harness, make_settings, open_harness

FIXTURES = Path(__file__).parents[5] / "packages" / "plc" / "tests" / "fixtures"


@dataclass
class ScriptedRunner:
    stdout: bytes = b""
    timed_out: bool = False
    unavailable: bool = False
    stdins: list[bytes] = field(default_factory=list[bytes])

    def run(
        self,
        image: str,
        args: list[str],
        *,
        stdin: bytes,
        limits: SandboxLimits,
        entrypoint: list[str] | None = None,
    ) -> SandboxResult:
        self.stdins.append(stdin)
        if self.unavailable:
            raise SandboxUnavailableError("no docker")
        return SandboxResult(
            exit_code=-1 if self.timed_out else 0,
            stdout=self.stdout,
            stderr=b"",
            duration_ms=1234,
            timed_out=self.timed_out,
        )


class ClientFactory(Protocol):
    def __call__(self, runner: ScriptedRunner, **settings: object) -> TestClient: ...


@pytest.fixture
def client_for(redis_url: str) -> Iterator[ClientFactory]:
    """A client whose session check is replaced by a fixed user (real sessions: see below)."""
    stack = ExitStack()

    def build(runner: ScriptedRunner, **settings: object) -> TestClient:
        values: dict[str, object] = {"redis_url": redis_url}
        values.update(settings)
        app = create_app(Settings(_env_file=None, **values))  # type: ignore[call-arg]
        service = CompilerService(runner, image="aiplc/strucpp:1.0.0")
        app.dependency_overrides[get_compiler_service] = lambda: service
        app.dependency_overrides[require_caller] = lambda: "test-user"
        client = TestClient(app, headers={"Origin": "http://localhost:3000"})
        return stack.enter_context(client)  # one event loop for the client's lifetime

    with stack:
        yield build


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def test_clean_compile(client_for: ClientFactory) -> None:
    runner = ScriptedRunner(fixture("driver_check_motor_start_stop.json"))
    response = client_for(runner).post("/v1/toolchain/compile", json={"source": "PROGRAM p"})
    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "diagnostics": [],
        "compiler": {"name": "strucpp", "version": "1.0.0"},
        "duration_ms": 1234,
    }


def test_compile_errors_are_a_200_result_with_the_compilers_messages(
    client_for: ClientFactory,
) -> None:
    runner = ScriptedRunner(fixture("driver_check_undeclared_variables.json"))
    response = client_for(runner).post("/v1/toolchain/compile", json={"source": "x"})
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is False
    assert body["diagnostics"][0] == {
        "line": 6,
        "column": 8,
        "end_line": 6,
        "end_column": 9,
        "severity": "error",
        "code": None,
        "message": "Undeclared variable 'X'",
    }
    assert len(body["diagnostics"]) == 3


def test_unlocated_diagnostic_is_null_not_guessed(client_for: ClientFactory) -> None:
    runner = ScriptedRunner(fixture("driver_check_unterminated_program.json"))
    body = client_for(runner).post("/v1/toolchain/compile", json={"source": "x"}).json()
    assert body["diagnostics"][0]["line"] is None
    assert body["diagnostics"][0]["column"] is None


def test_source_over_64_kib_is_413_and_never_compiled(client_for: ClientFactory) -> None:
    runner = ScriptedRunner()
    response = client_for(runner).post(
        "/v1/toolchain/compile", json={"source": "x" * (64 * 1024 + 1)}
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"
    assert runner.stdins == []


def test_body_over_the_api_limit_is_413(client_for: ClientFactory) -> None:
    response = client_for(ScriptedRunner()).post(
        "/v1/toolchain/compile",
        content=b'{"source": "' + b"x" * MAX_BODY_BYTES + b'"}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


@pytest.mark.parametrize("body", [{}, {"source": 3}, {"src": "x"}])
def test_invalid_request_is_422(body: dict[str, object], client_for: ClientFactory) -> None:
    response = client_for(ScriptedRunner()).post("/v1/toolchain/compile", json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_rate_limit_returns_429_with_retry_after(client_for: ClientFactory) -> None:
    runner = ScriptedRunner(fixture("driver_check_motor_start_stop.json"))
    client = client_for(runner, compile_rate_limit=2, compile_rate_window_seconds=60)
    for _ in range(2):
        assert client.post("/v1/toolchain/compile", json={"source": "x"}).status_code == 200
    response = client.post("/v1/toolchain/compile", json={"source": "x"})
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "rate_limited"
    assert response.json()["error"]["retryable"] is True
    assert 1 <= int(response.headers["Retry-After"]) <= 60
    assert len(runner.stdins) == 2


def test_compiler_unavailable_is_503(client_for: ClientFactory) -> None:
    response = client_for(ScriptedRunner(unavailable=True)).post(
        "/v1/toolchain/compile", json={"source": "x"}
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"


def test_timeout_is_504_and_retryable(client_for: ClientFactory) -> None:
    response = client_for(ScriptedRunner(timed_out=True)).post(
        "/v1/toolchain/compile", json={"source": "x"}
    )
    assert response.status_code == 504
    error = response.json()["error"]
    assert error["code"] == "timeout"
    assert error["retryable"] is True
    assert response.headers["X-Request-ID"] == error["request_id"]


def test_info_reports_the_pinned_images(client_for: ClientFactory) -> None:
    body = client_for(ScriptedRunner()).get("/v1/toolchain/info").json()
    assert body["compiler"] == {
        "name": "strucpp",
        "version": "1.0.0",
        "image": "aiplc/strucpp:1.0.0",
    }
    assert body["runtime"]["name"] == "openplc-runtime"
    assert body["runtime"]["version"] == "v4.4.1"
    assert body["runtime"]["image"].startswith(
        "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:"
    )


@pytest.mark.parametrize(
    ("image", "version"),
    [
        ("aiplc/strucpp:1.0.0", "1.0.0"),
        ("ghcr.io/a/b:v4.4.1@sha256:abc", "v4.4.1"),
        ("localhost:5000/strucpp:2.0.0", "2.0.0"),
        ("localhost:5000/strucpp", "unknown"),
    ],
)
def test_image_version(image: str, version: str) -> None:
    assert image_version(image) == version


def test_contract_is_in_the_openapi_document(client_for: ClientFactory) -> None:
    spec = client_for(ScriptedRunner()).get("/openapi.json").json()
    assert {"/v1/toolchain/compile", "/v1/toolchain/info"} <= set(spec["paths"])
    assert {"CompileRequest", "CompileResult", "Diagnostic", "ToolchainInfo"} <= set(
        spec["components"]["schemas"]
    )
    compile_responses = spec["paths"]["/v1/toolchain/compile"]["post"]["responses"]
    assert {"200", "413", "422", "429", "503", "504"} <= set(compile_responses)


# --- access (B3): a session is required; per-user limit ----------------------------------


@contextmanager
def signed_in_harness(
    db: Engine, database_url: str, redis_url: str, **overrides: object
) -> Generator[tuple[Harness, ScriptedRunner]]:
    with open_harness(db, make_settings(database_url, redis_url, **overrides)) as harness:
        runner = ScriptedRunner(fixture("driver_check_motor_start_stop.json"))
        service = CompilerService(runner, image="aiplc/strucpp:1.0.0")
        harness.app.dependency_overrides[get_compiler_service] = lambda: service
        yield harness, runner


def test_compile_and_info_need_a_session(db: Engine, database_url: str, redis_url: str) -> None:
    with signed_in_harness(db, database_url, redis_url) as (harness, runner):
        anonymous = harness.browser()
        compile_response = anonymous.post("/v1/toolchain/compile", json={"source": "x"})
        assert compile_response.status_code == 401
        assert anonymous.get("/v1/toolchain/info").status_code == 401
        assert runner.stdins == []

        ada = harness.user("ada@example.com")
        assert ada.post("/v1/toolchain/compile", json={"source": "x"}).status_code == 200
        assert ada.get("/v1/toolchain/info").status_code == 200


def test_the_compile_limit_is_per_user(db: Engine, database_url: str, redis_url: str) -> None:
    with signed_in_harness(
        db, database_url, redis_url, compile_rate_limit=2, compile_rate_window_seconds=60
    ) as (harness, _):
        ada = harness.user("ada@example.com")
        bob = harness.user("bob@example.com", name="Bob")
        for _ in range(2):
            assert ada.post("/v1/toolchain/compile", json={"source": "x"}).status_code == 200
        assert ada.post("/v1/toolchain/compile", json={"source": "x"}).status_code == 429
        # Same IP (the test client), different user: not limited.
        assert bob.post("/v1/toolchain/compile", json={"source": "x"}).status_code == 200
