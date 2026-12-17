"""toolchain.v1 (docs/specs/toolchain.md) through the HTTP layer, with a scripted sandbox."""

from dataclasses import dataclass, field
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from aiplc_api.main import MAX_BODY_BYTES, create_app
from aiplc_api.routes.toolchain import get_compiler_service, image_version
from aiplc_core.config import Settings
from aiplc_plc.compiler import CompilerService
from aiplc_plc.sandbox import SandboxLimits, SandboxResult, SandboxUnavailableError

FIXTURES = Path(__file__).parents[3] / "packages" / "plc" / "tests" / "fixtures"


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


def client_for(runner: ScriptedRunner, **settings: object) -> TestClient:
    app = create_app(Settings(_env_file=None, **settings))  # type: ignore[call-arg]
    service = CompilerService(runner, image="aiplc/strucpp:1.0.0")
    app.dependency_overrides[get_compiler_service] = lambda: service
    return TestClient(app)


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def test_clean_compile() -> None:
    runner = ScriptedRunner(fixture("driver_check_motor_start_stop.json"))
    response = client_for(runner).post("/v1/toolchain/compile", json={"source": "PROGRAM p"})
    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "diagnostics": [],
        "compiler": {"name": "strucpp", "version": "1.0.0"},
        "duration_ms": 1234,
    }


def test_compile_errors_are_a_200_result_with_the_compilers_messages() -> None:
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


def test_unlocated_diagnostic_is_null_not_guessed() -> None:
    runner = ScriptedRunner(fixture("driver_check_unterminated_program.json"))
    body = client_for(runner).post("/v1/toolchain/compile", json={"source": "x"}).json()
    assert body["diagnostics"][0]["line"] is None
    assert body["diagnostics"][0]["column"] is None


def test_source_over_64_kib_is_413_and_never_compiled() -> None:
    runner = ScriptedRunner()
    response = client_for(runner).post(
        "/v1/toolchain/compile", json={"source": "x" * (64 * 1024 + 1)}
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"
    assert runner.stdins == []


def test_body_over_the_api_limit_is_413() -> None:
    response = client_for(ScriptedRunner()).post(
        "/v1/toolchain/compile",
        content=b'{"source": "' + b"x" * MAX_BODY_BYTES + b'"}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


@pytest.mark.parametrize("body", [{}, {"source": 3}, {"src": "x"}])
def test_invalid_request_is_422(body: dict[str, object]) -> None:
    response = client_for(ScriptedRunner()).post("/v1/toolchain/compile", json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_rate_limit_returns_429_with_retry_after() -> None:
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


def test_compiler_unavailable_is_503() -> None:
    response = client_for(ScriptedRunner(unavailable=True)).post(
        "/v1/toolchain/compile", json={"source": "x"}
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"


def test_timeout_is_504_and_retryable() -> None:
    response = client_for(ScriptedRunner(timed_out=True)).post(
        "/v1/toolchain/compile", json={"source": "x"}
    )
    assert response.status_code == 504
    error = response.json()["error"]
    assert error["code"] == "timeout"
    assert error["retryable"] is True
    assert response.headers["X-Request-ID"] == error["request_id"]


def test_info_reports_the_pinned_images() -> None:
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


def test_contract_is_in_the_openapi_document() -> None:
    spec = client_for(ScriptedRunner()).get("/openapi.json").json()
    assert {"/v1/toolchain/compile", "/v1/toolchain/info"} <= set(spec["paths"])
    assert {"CompileRequest", "CompileResult", "Diagnostic", "ToolchainInfo"} <= set(
        spec["components"]["schemas"]
    )
    compile_responses = spec["paths"]["/v1/toolchain/compile"]["post"]["responses"]
    assert {"200", "413", "422", "429", "503", "504"} <= set(compile_responses)
