"""Adapter for the PLC runtime that executes compiled programs (ADR-0003).

:class:`RuntimeAdapter` is the interface the rest of the system uses; :class:`OpenPlcV4Adapter`
implements it for OpenPLC Runtime v4's REST API (``docs/spikes/b1-openplc-v4.md`` §3). Callers
never see the runtime's endpoints, status strings or token handling.
"""

from __future__ import annotations

import asyncio
import re
import ssl
import time
from collections.abc import Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from pathlib import Path
from types import TracebackType
from typing import Any, Protocol, Self

import httpx2
import structlog
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from aiplc_plc.debug import DebugReader, WatchedVariable
from aiplc_plc.errors import (
    RuntimeBuildError,
    RuntimeCommandError,
    RuntimeUnavailableError,
    RuntimeUploadError,
)

log: structlog.stdlib.BoundLogger = structlog.get_logger("aiplc.plc.runtime")

# Tokens live 15 minutes on the runtime; log in again well before that.
TOKEN_REFRESH_SECONDS = 12 * 60
BUILD_POLL_SECONDS = 0.5
# The runtime puts a level in front of every line that a tool of the build printed.
_LEVEL = re.compile(r"^\[[A-Z]+\] ")
# An error the C++ compiler reports at a place in the program's generated code, with that line.
_BUILD_ERROR = re.compile(r"core/generated/\S+:\d+:\d+: error: ([^\n]+)(?:\n\s*\d+ \| *([^\n]+))?")
# Lines that quote the program: messages about its code, and the code itself. Its names may hold
# any word, so they say nothing about the build.
_QUOTED = re.compile(r":\d+:\d+: (?:error|warning|note): |^\s*\d* +\|")
# The build itself broke, whatever else it printed.
_BUILD_FAULT = re.compile(
    r"internal compiler error|Killed signal|(?:^|\] )Killed|No space left on device"
    r"|[Cc]annot allocate memory|out of memory allocating"
)


def build_refusal(logs: Sequence[str]) -> str | None:
    """The first error a build log reports in the program itself; None for any other failure."""
    lines = [_LEVEL.sub("", line) for entry in logs for line in entry.splitlines()]
    found = _BUILD_ERROR.search("\n".join(lines))
    own = (line for line in lines if not _QUOTED.search(line))
    if found is None or any(_BUILD_FAULT.search(line) for line in own):
        return None
    error, line = found.groups()
    return (error.strip() + (f" (generated code: {line.strip()})" if line else ""))[:500]


class RuntimeState(StrEnum):
    EMPTY = "EMPTY"
    INIT = "INIT"
    RUNNING = "RUNNING"
    STOPPED = "STOPPED"
    ERROR = "ERROR"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class RuntimeStatus:
    state: RuntimeState
    switch_position: str | None
    raw: str


@dataclass(frozen=True)
class BuildResult:
    """A program the runtime built successfully, with provenance for run reports (B4)."""

    duration_ms: int
    logs: list[str]
    runtime_version: str
    runtime_image: str


class RuntimeLogEntry(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    id: int
    level: str = ""
    message: str = ""
    timestamp: str = ""


# Response bodies of the runtime's REST API, validated so a changed upstream fails loudly.
class _Reply(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class _UploadReply(_Reply):
    upload_failure: str | None = Field(default=None, alias="UploadFileFail")
    compilation_status: str | None = Field(default=None, alias="CompilationStatus")


class _BuildReply(_Reply):
    status: str = ""
    logs: list[str] | None = None
    exit_code: int | None = None


class _StatusReply(_Reply):
    status: str = ""
    switch_position: str | None = Field(default=None, alias="switchPosition")


class _LogsReply(_Reply):
    entries: list[RuntimeLogEntry] = Field(
        default_factory=list[RuntimeLogEntry], alias="runtime-logs"
    )


class _VersionReply(_Reply):
    version: str = "unknown"


class _LoginReply(_Reply):
    access_token: str = ""


def _parse[ReplyT: _Reply](model: type[ReplyT], response: httpx2.Response) -> ReplyT:
    try:
        return model.model_validate_json(response.content or b"{}")
    except ValidationError:
        log.error("runtime_reply_invalid", status=response.status_code, model=model.__name__)
        raise RuntimeUnavailableError("The PLC runtime sent an unexpected reply.") from None


class RuntimeAdapter(Protocol):
    """What the system needs from a PLC runtime: load a program, run it, observe it."""

    @property
    def image(self) -> str: ...

    async def version(self) -> str: ...

    async def upload(self, package: bytes) -> BuildResult: ...

    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    async def status(self) -> RuntimeStatus: ...

    async def logs(self, since_id: int | None = None) -> list[RuntimeLogEntry]: ...


def tls_verification(ca_file: Path | None, *, verify: bool) -> ssl.SSLContext | bool:
    """TLS settings for the runtime's HTTPS API: a pinned CA file, system CAs, or (dev) none."""
    if not verify:
        log.warning("runtime_tls_verification_disabled")
        return False
    if ca_file is not None:
        return ssl.create_default_context(cafile=str(ca_file))
    return True


def _strip_prefix(value: str) -> str:
    """``STATUS:RUNNING`` -> ``RUNNING``; the runtime prefixes its status words."""
    return value.split(":", 1)[1] if ":" in value else value


@dataclass
class _Session:
    token: str | None = None
    issued_at: float = field(default=0.0)


class OpenPlcV4Adapter:
    """:class:`RuntimeAdapter` for OpenPLC Runtime v4.

    On first use it creates the admin account from the configured credentials if the runtime
    has none yet (the runtime lets the first account be created without a token), then logs in.
    """

    def __init__(
        self,
        base_url: str,
        *,
        username: str,
        password: str,
        image: str,
        verify: ssl.SSLContext | bool = True,
        build_timeout_seconds: float = 180.0,
        request_timeout_seconds: float = 15.0,
        transport: httpx2.AsyncBaseTransport | None = None,
    ) -> None:
        self._username = username
        self._password = password
        self._image = image
        self._build_timeout = build_timeout_seconds
        self._base_url = base_url
        self._verify = verify
        self._client = httpx2.AsyncClient(
            base_url=f"{base_url.rstrip('/')}/api",
            verify=verify,
            timeout=request_timeout_seconds,
            transport=transport,
            trust_env=False,  # the runtime is local; never route it through a proxy
        )
        self._session = _Session()
        self._login_lock = asyncio.Lock()

    @property
    def image(self) -> str:
        return self._image

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        await self._client.aclose()

    # --- public API ---------------------------------------------------------------------

    async def version(self) -> str:
        response = await self._send("GET", "/version", authenticated=False)
        return _parse(_VersionReply, response).version

    async def upload(self, package: bytes) -> BuildResult:
        """Upload a program package and wait for the runtime to build it."""
        started = time.monotonic()
        response = await self._request(
            "POST", "/upload-file", files={"file": ("program.zip", package, "application/zip")}
        )
        body = _parse(_UploadReply, response)
        failure = body.upload_failure or ""
        if response.status_code >= 400 or failure or body.compilation_status == "FAILED":
            log.error("runtime_upload_rejected", status=response.status_code, reason=failure)
            raise RuntimeUploadError(f"The runtime rejected the program: {failure or 'unknown'}")

        deadline = started + self._build_timeout
        while True:
            build = _parse(_BuildReply, await self._request("GET", "/compilation-status"))
            state = build.status
            logs = build.logs or []
            if state == "SUCCESS":
                duration_ms = int((time.monotonic() - started) * 1000)
                version = await self.version()
                log.info("runtime_build_succeeded", duration_ms=duration_ms)
                return BuildResult(
                    duration_ms=duration_ms,
                    logs=logs,
                    runtime_version=version,
                    runtime_image=self._image,
                )
            if state == "FAILED":
                log.warning("runtime_build_failed", exit_code=build.exit_code)
                raise RuntimeBuildError(
                    "The runtime could not build the program.",
                    logs=logs,
                    refusal=build_refusal(logs),
                )
            if time.monotonic() > deadline:
                raise RuntimeBuildError("The runtime build did not finish in time.", logs=logs)
            await asyncio.sleep(BUILD_POLL_SECONDS)

    async def start(self) -> None:
        await self._command("/start-plc", expected="START:OK")

    async def stop(self) -> None:
        await self._command("/stop-plc", expected="STOP:OK")

    async def status(self) -> RuntimeStatus:
        body = _parse(_StatusReply, await self._request("GET", "/status"))
        word = _strip_prefix(body.status)
        state = RuntimeState(word) if word in RuntimeState.__members__ else RuntimeState.UNKNOWN
        return RuntimeStatus(state=state, switch_position=body.switch_position, raw=body.status)

    async def wait_for_state(self, state: RuntimeState, timeout_seconds: float = 10.0) -> None:
        deadline = time.monotonic() + timeout_seconds
        while True:
            current = await self.status()
            if current.state is state:
                return
            if time.monotonic() > deadline:
                raise RuntimeCommandError(
                    f"The runtime did not reach {state.value} (it is {current.state.value})."
                )
            await asyncio.sleep(0.2)

    async def logs(self, since_id: int | None = None) -> list[RuntimeLogEntry]:
        params = {"id": str(since_id)} if since_id is not None else None
        response = await self._request("GET", "/runtime-logs", params=params)
        return _parse(_LogsReply, response).entries

    def debug_reader(self, watched: Sequence[WatchedVariable]) -> DebugReader:
        """A connection that reads ``watched`` from the running program (ADR-0019)."""
        return DebugReader(self._base_url, self._debug_token, watched, verify=self._verify)

    async def program_md5(self) -> str:
        """Which program runs now: the MD5 of its source. It fails while none does."""
        async with self.debug_reader(()) as reader:
            return await reader.program_md5()

    async def read_once(self, watched: Sequence[WatchedVariable]) -> tuple[bool | int, ...]:
        """The values of ``watched`` in the running program now."""
        async with self.debug_reader(watched) as reader:
            return (await reader.read()).values

    # --- internals ----------------------------------------------------------------------

    async def _debug_token(self) -> str:
        await self._ensure_session()
        return self._session.token or ""

    async def _command(self, path: str, *, expected: str) -> None:
        response = await self._request("GET", path)
        answer = _parse(_StatusReply, response).status
        if response.status_code >= 400 or answer != expected:
            log.warning("runtime_command_refused", path=path, answer=answer)
            raise RuntimeCommandError(f"The runtime refused the command ({answer or 'no answer'}).")

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx2.Response:
        await self._ensure_session()
        response = await self._send(method, path, **kwargs)
        if response.status_code == 401:
            # Token expired or revoked (a password change ends every session): log in once more.
            self._session = _Session()
            await self._ensure_session()
            response = await self._send(method, path, **kwargs)
        return response

    async def _send(
        self, method: str, path: str, *, authenticated: bool = True, **kwargs: Any
    ) -> httpx2.Response:
        headers: dict[str, str] = {}
        if authenticated and self._session.token:
            headers["Authorization"] = f"Bearer {self._session.token}"
        try:
            return await self._client.request(method, path, headers=headers, **kwargs)
        except httpx2.HTTPError as error:
            log.error("runtime_unreachable", path=path, error=type(error).__name__)
            raise RuntimeUnavailableError("The PLC runtime is unreachable.") from error

    async def _ensure_session(self) -> None:
        async with self._login_lock:
            fresh = time.monotonic() - self._session.issued_at < TOKEN_REFRESH_SECONDS
            if self._session.token and fresh:
                return
            await self._bootstrap_admin()
            response = await self._send(
                "POST",
                "/login",
                authenticated=False,
                json={"username": self._username, "password": self._password},
            )
            if response.status_code != 200:
                log.error("runtime_login_failed", status=response.status_code)
                raise RuntimeUnavailableError("The PLC runtime refused our credentials.")
            token = _parse(_LoginReply, response).access_token
            if not token:
                raise RuntimeUnavailableError("The PLC runtime returned no session token.")
            self._session = _Session(token=token, issued_at=time.monotonic())

    async def _bootstrap_admin(self) -> None:
        if self._session.issued_at:
            return  # an account exists: we logged in with it before
        response = await self._send(
            "POST",
            "/create-user",
            authenticated=False,
            json={"username": self._username, "password": self._password, "role": "admin"},
        )
        if response.status_code == 201:
            log.info("runtime_admin_created", username=self._username)
        elif response.status_code not in (401, 409):
            log.error("runtime_bootstrap_failed", status=response.status_code)
            raise RuntimeUnavailableError("The PLC runtime could not be initialised.")
