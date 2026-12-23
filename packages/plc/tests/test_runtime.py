"""OpenPlcV4Adapter against a scripted runtime (replies shaped as recorded in the B1 spike)."""

import json
import shutil
import ssl
import subprocess
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import httpx2
import pytest

from aiplc_plc import runtime as runtime_module
from aiplc_plc.errors import (
    RuntimeBuildError,
    RuntimeCommandError,
    RuntimeUnavailableError,
    RuntimeUploadError,
)
from aiplc_plc.runtime import OpenPlcV4Adapter, RuntimeState, build_refusal, tls_verification

IMAGE = "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:abc"
Handler = Callable[[httpx2.Request], httpx2.Response]


@dataclass
class FakeRuntime:
    """Minimal OpenPLC v4 REST API: accounts, tokens, upload, build, start/stop, status."""

    users: dict[str, str] = field(default_factory=dict[str, str])
    build_states: list[str] = field(default_factory=lambda: ["COMPILING", "SUCCESS"])
    build_logs: list[str] = field(default_factory=lambda: ["[INFO] Build finished successfully"])
    upload_failure: str = ""
    state: str = "EMPTY"
    tokens_issued: int = 0
    reject_token: str | None = None
    calls: list[str] = field(default_factory=list[str])
    uploads: list[bytes] = field(default_factory=list[bytes])

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        path = request.url.path.removeprefix("/api")
        self.calls.append(f"{request.method} {path}")
        if path == "/version":
            return httpx2.Response(200, json={"version": "v4.4.1"})
        if path == "/create-user":
            body = json.loads(request.content)
            if self.users:
                return httpx2.Response(401, json={"msg": "Missing Authorization Header"})
            self.users[body["username"]] = body["password"]
            return httpx2.Response(201, json={"id": 1, "msg": "User created"})
        if path == "/login":
            body = json.loads(request.content)
            if self.users.get(body["username"]) != body["password"]:
                return httpx2.Response(401, json="Wrong username or password")
            self.tokens_issued += 1
            return httpx2.Response(200, json={"access_token": f"token-{self.tokens_issued}"})
        auth = request.headers.get("Authorization", "")
        if not auth.startswith("Bearer token-") or auth == f"Bearer {self.reject_token}":
            return httpx2.Response(401, json={"msg": "Token has expired"})
        if path == "/upload-file":
            self.uploads.append(request.content)
            if self.upload_failure:
                return httpx2.Response(
                    200, json={"UploadFileFail": self.upload_failure, "CompilationStatus": "FAILED"}
                )
            return httpx2.Response(
                200, json={"UploadFileFail": "", "CompilationStatus": "COMPILING"}
            )
        if path == "/compilation-status":
            state = self.build_states.pop(0) if len(self.build_states) > 1 else self.build_states[0]
            done = state in ("SUCCESS", "FAILED")
            return httpx2.Response(
                200,
                json={
                    "status": state,
                    "logs": self.build_logs,
                    "exit_code": (0 if state == "SUCCESS" else 1) if done else None,
                },
            )
        if path == "/start-plc":
            if self.state == "EMPTY":
                return httpx2.Response(200, json={"status": "START:FAILED"})
            self.state = "RUNNING"
            return httpx2.Response(200, json={"status": "START:OK"})
        if path == "/stop-plc":
            self.state = "STOPPED"
            return httpx2.Response(200, json={"status": "STOP:OK"})
        if path == "/status":
            return httpx2.Response(
                200, json={"status": f"STATUS:{self.state}", "switchPosition": "run"}
            )
        if path == "/runtime-logs":
            return httpx2.Response(
                200,
                json={
                    "runtime-logs": [
                        {
                            "id": 7,
                            "level": "INFO",
                            "message": "PLC State: RUNNING",
                            "timestamp": "t",
                        }
                    ]
                },
            )
        return httpx2.Response(404)


@pytest.fixture(autouse=True)
def fast_polling(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(runtime_module, "BUILD_POLL_SECONDS", 0)


def adapter(fake: Handler, build_timeout_seconds: float = 180.0) -> OpenPlcV4Adapter:
    return OpenPlcV4Adapter(
        "https://runtime:8443/",
        username="aiplc",
        password="secret-password",
        image=IMAGE,
        transport=httpx2.MockTransport(fake),
        build_timeout_seconds=build_timeout_seconds,
    )


async def test_first_use_creates_the_admin_then_logs_in() -> None:
    fake = FakeRuntime()
    async with adapter(fake) as plc:
        status = await plc.status()
    assert fake.users == {"aiplc": "secret-password"}
    assert fake.calls[:3] == ["POST /create-user", "POST /login", "GET /status"]
    assert status.state is RuntimeState.EMPTY
    assert status.raw == "STATUS:EMPTY"
    assert status.switch_position == "run"


async def test_existing_account_is_used_as_is() -> None:
    fake = FakeRuntime(users={"aiplc": "secret-password"})
    async with adapter(fake) as plc:
        await plc.status()
        await plc.status()
    assert fake.users == {"aiplc": "secret-password"}
    assert fake.tokens_issued == 1


async def test_wrong_credentials_are_reported_as_unavailable() -> None:
    fake = FakeRuntime(users={"aiplc": "another-password"})
    async with adapter(fake) as plc:
        with pytest.raises(RuntimeUnavailableError, match="credentials"):
            await plc.status()


async def test_upload_waits_for_the_build_and_records_provenance() -> None:
    fake = FakeRuntime(build_states=["UNZIPPING", "COMPILING", "COMPILING", "SUCCESS"])
    async with adapter(fake) as plc:
        build = await plc.upload(b"PK-zip")
    assert fake.uploads and b"PK-zip" in fake.uploads[0]
    assert b'filename="program.zip"' in fake.uploads[0]
    assert build.runtime_version == "v4.4.1"
    assert build.runtime_image == IMAGE
    assert build.logs == ["[INFO] Build finished successfully"]
    assert fake.calls.count("GET /compilation-status") == 4


async def test_rejected_upload() -> None:
    fake = FakeRuntime(upload_failure="ZIP validation failed")
    async with adapter(fake) as plc:
        with pytest.raises(RuntimeUploadError, match="ZIP validation failed"):
            await plc.upload(b"zip")


async def test_failed_build_carries_the_runtime_log() -> None:
    fake = FakeRuntime(build_states=["COMPILING", "FAILED"], build_logs=["[ERROR] missing file"])
    async with adapter(fake) as plc:
        with pytest.raises(RuntimeBuildError) as caught:
            await plc.upload(b"zip")
    assert caught.value.logs == ["[ERROR] missing file"]
    assert caught.value.refusal is None


@pytest.mark.parametrize(
    ("logs", "refusal"),
    [
        # What the runtime reports for a named constant as a CASE label.
        (
            [
                "[INFO] g++ -c core/generated/pou_MAIN.cpp\n",
                "[ERROR] core/generated/pou_MAIN.cpp: In member function \u2018void run()\u2019:\n",
                "[ERROR] core/generated/pou_MAIN.cpp:18:14: error: use of \u2018this\u2019 in a"
                " constant expression\n",
                "[ERROR]    18 |         case IDLE:\n",
                "[ERROR]       |              ^~~~\n",
                "[ERROR] make: *** [scripts/Makefile.strucpp:178: build/pou_MAIN.o] Error 1\n",
            ],
            "use of \u2018this\u2019 in a constant expression (generated code: case IDLE:)",
        ),
        # The program's own text is no sign of a broken build, behind the level either.
        (
            [
                "[ERROR] core/generated/pou_P.cpp:9:3: error: \u2018X\u2019 was not declared\n",
                '[ERROR]     9 |         X = "No space left on device";\n',
            ],
            "\u2018X\u2019 was not declared (generated code: X =",
        ),
        (
            [
                "[ERROR] core/generated/pou_P.cpp:9:3: error: expected \u2018;\u2019\n",
                "[ERROR] Killed\n",
            ],
            None,
        ),
        (
            [
                "g++ -c core/generated/pou_P.cpp",
                "core/generated/pou_P.cpp:18:14: error: use of 'this' in a constant expression",
                "   18 |         case S0:",
                "core/generated/pou_P.cpp:23:14: error: another one",
            ],
            "use of 'this' in a constant expression (generated code: case S0:)",
        ),
        (
            ["core/generated/pou_P.cpp:9:3: error: 'FOOBAR' was not declared in this scope"],
            "'FOOBAR' was not",
        ),
        # A name of the program is not a sign of a broken build.
        (
            [
                "core/generated/pou_KILLED.cpp:9:3: error: 'X' was not declared",
                "    9 |         case No space left on device:",
                "make: *** [scripts/Makefile.strucpp:178: build/pou_KILLED.o] Error 1",
            ],
            "'X' was not declared",
        ),
        # An error outside the generated code: the image is broken, not the program.
        (["core/src/plc_app/shim.cpp:41:9: error: no member named get_tasks"], None),
        (["/usr/include/c++/14/cstdio:42:1: error: expected ';'"], None),
        # The build itself broke: nothing is known about the program.
        (["g++: fatal error: Killed signal terminated program cc1plus"], None),
        (
            [
                "core/generated/pou_P.cpp:9:3: error: expected ';'",
                "cc1plus: No space left on device",
            ],
            None,
        ),
        (["core/generated/pou_P.cpp:9:3: internal compiler error: Segmentation fault"], None),
        (["make: *** [scripts/Makefile.strucpp:178: build/pou_P.o] Error 1"], None),
        ([], None),
    ],
)
def test_only_an_error_in_the_program_is_a_refusal(logs: list[str], refusal: str | None) -> None:
    found = build_refusal(logs)
    assert (found is None) if refusal is None else (found or "").startswith(refusal)


async def test_build_that_never_finishes_times_out() -> None:
    fake = FakeRuntime(build_states=["COMPILING"])
    async with adapter(fake, build_timeout_seconds=0.05) as plc:
        with pytest.raises(RuntimeBuildError, match="in time"):
            await plc.upload(b"zip")


async def test_start_stop_and_status() -> None:
    fake = FakeRuntime(state="STOPPED")
    async with adapter(fake) as plc:
        await plc.start()
        await plc.wait_for_state(RuntimeState.RUNNING, timeout_seconds=1)
        assert (await plc.status()).state is RuntimeState.RUNNING
        await plc.stop()
        assert (await plc.status()).state is RuntimeState.STOPPED


async def test_refused_start_is_an_error() -> None:
    async with adapter(FakeRuntime(state="EMPTY")) as plc:
        with pytest.raises(RuntimeCommandError, match="START:FAILED"):
            await plc.start()


async def test_expired_token_is_renewed_once() -> None:
    fake = FakeRuntime(users={"aiplc": "secret-password"}, reject_token="token-1")
    async with adapter(fake) as plc:
        status = await plc.status()
    assert status.state is RuntimeState.EMPTY
    assert fake.tokens_issued == 2


async def test_unknown_status_word_is_unknown_not_a_crash() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/status"):
            return httpx2.Response(200, json={"status": "No response from runtime"})
        return FakeRuntime(users={"aiplc": "secret-password"})(request)

    async with adapter(handler) as plc:
        assert (await plc.status()).state is RuntimeState.UNKNOWN


async def test_unreachable_runtime() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("refused", request=request)

    async with adapter(handler) as plc:
        with pytest.raises(RuntimeUnavailableError, match="unreachable"):
            await plc.version()


async def test_unexpected_reply_shape_fails_loudly() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/version"):
            return httpx2.Response(200, json={"version": ["not", "a", "string"]})
        return httpx2.Response(404)

    async with adapter(handler) as plc:
        with pytest.raises(RuntimeUnavailableError, match="unexpected reply"):
            await plc.version()


async def test_logs() -> None:
    async with adapter(FakeRuntime()) as plc:
        (entry,) = await plc.logs(since_id=5)
    assert (entry.id, entry.level, entry.message) == (7, "INFO", "PLC State: RUNNING")


def test_tls_verification_choices(tmp_path: Path) -> None:
    assert tls_verification(None, verify=True) is True
    assert tls_verification(None, verify=False) is False


OPENSSL = shutil.which("openssl")


@pytest.mark.skipif(OPENSSL is None, reason="needs the openssl CLI")
def test_tls_verification_pins_a_ca_file(tmp_path: Path) -> None:
    assert OPENSSL is not None
    cert, key = tmp_path / "ca.crt", tmp_path / "ca.key"
    subprocess.run(  # noqa: S603 - fixed arguments
        [
            OPENSSL, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-keyout", str(key), "-out", str(cert), "-subj", "/CN=test",
        ],
        check=True,
        capture_output=True,
    )  # fmt: skip
    context = tls_verification(cert, verify=True)
    assert isinstance(context, ssl.SSLContext)
    assert context.verify_mode is ssl.CERT_REQUIRED
    assert context.check_hostname is True
