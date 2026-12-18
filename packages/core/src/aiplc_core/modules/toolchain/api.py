"""``toolchain.v1``: compile Structured Text and report the compiler's diagnostics.

Contract: docs/specs/toolchain.md. The router stays thin: compiling lives in
``aiplc_plc.compiler``; this module validates, rate-limits and maps results and errors.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.errors import RateLimitedError, UnauthorizedError
from aiplc_core.kernel.http.deps import KernelDep, MetaDep
from aiplc_core.kernel.http.errors import ErrorResponse
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.modules.identity import OptionalUserDep
from aiplc_core.modules.toolchain.errors import toolchain_errors
from aiplc_core.modules.toolchain.module import ToolchainModule
from aiplc_core.modules.toolchain.schemas import (
    CompileRequest,
    CompileResult,
    CompilerName,
    ToolchainComponent,
    ToolchainInfo,
)
from aiplc_plc import pins
from aiplc_plc.compiler import CompilerService

log = get_logger("aiplc.api.toolchain")

router = APIRouter(prefix="/v1/toolchain", tags=["toolchain"])


def _error(description: str) -> dict[str, Any]:
    return {"model": ErrorResponse, "description": description}


def get_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_compiler_service(request: Request) -> CompilerService:
    toolchain: ToolchainModule = request.app.state.modules.toolchain
    return toolchain.compiler


async def require_caller(
    user: OptionalUserDep, kernel: KernelDep, meta: MetaDep
) -> tuple[str, str]:
    """A session is required; returns the rate-limit scope and key for the caller.

    ``AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS`` (development only, refused in production, removed in F3)
    lets anonymous callers in, limited per client IP.
    """
    if user is not None:
        return "compile_user", str(user.id)
    if kernel.settings.toolchain_allow_anonymous:
        return "compile_ip", meta.ip_address or "unknown"
    raise UnauthorizedError("Sign in to continue.")


CallerDep = Annotated[tuple[str, str], Depends(require_caller)]


async def enforce_compile_access(caller: CallerDep, kernel: KernelDep) -> None:
    """Compiles are rate-limited per user (per IP under the anonymous development flag)."""
    settings = kernel.settings
    scope, key = caller
    window = Window(settings.compile_rate_limit, settings.compile_rate_window_seconds)
    retry_after = await kernel.limiter.hit(scope, key, window)
    if retry_after is not None:
        log.info("compile_rate_limited", retry_after=retry_after)
        raise RateLimitedError(
            "Too many compile requests. Try again shortly.", retry_after_seconds=retry_after
        )


SettingsDep = Annotated[Settings, Depends(get_settings)]
CompilerDep = Annotated[CompilerService, Depends(get_compiler_service)]


def image_version(image: str) -> str:
    """``repo/name:1.0.0@sha256:…`` -> ``1.0.0``; ``unknown`` when the image has no tag."""
    reference = image.split("@", 1)[0]
    name_and_tag = reference.rsplit("/", 1)[-1]
    return name_and_tag.split(":", 1)[1] if ":" in name_and_tag else "unknown"


@router.post(
    "/compile",
    dependencies=[Depends(enforce_compile_access)],
    responses={
        401: _error("No session (unless the development anonymous flag is set)"),
        413: _error("Source over 64 KiB, or body over the API limit"),
        429: _error("Too many compiles from this user; see Retry-After"),
        503: _error("The compiler sandbox could not be started"),
        504: _error("The compile did not finish within its time limit"),
    },
)
def compile_source(body: CompileRequest, compiler: CompilerDep) -> CompileResult:
    """Compile one Structured Text source and return its diagnostics.

    Returns 200 whether or not the program compiled: compile errors are the result.
    """
    with toolchain_errors():
        result = compiler.compile(body.source)
    log.info(
        "compile_finished",
        ok=result.ok,
        diagnostics=len(result.diagnostics),
        source_bytes=len(body.source.encode("utf-8")),
        duration_ms=result.duration_ms,
        compiler_version=result.compiler.version,
    )
    return CompileResult(
        ok=result.ok,
        diagnostics=result.diagnostics,
        compiler=CompilerName(name=result.compiler.name, version=result.compiler.version),
        duration_ms=result.duration_ms,
    )


@router.get(
    "/info",
    dependencies=[Depends(require_caller)],
    responses={401: _error("No session (unless the development anonymous flag is set)")},
)
async def toolchain_info(settings: SettingsDep) -> ToolchainInfo:
    """The pinned compiler and runtime. Read from configuration; needs no running service."""
    return ToolchainInfo(
        compiler=ToolchainComponent(
            name=pins.COMPILER_NAME,
            version=image_version(settings.compiler_image),
            image=settings.compiler_image,
        ),
        runtime=ToolchainComponent(
            name=pins.RUNTIME_NAME,
            version=image_version(settings.plc_runtime_image),
            image=settings.plc_runtime_image,
        ),
    )
