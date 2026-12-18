"""Errors raised by the PLC toolchain adapters.

All extend :class:`aiplc_core.kernel.errors.AppError`, so the API turns them into the canonical
error envelope without knowing about the toolchain. Messages are safe to show to users; details that
could help an attacker (paths, container ids, raw runtime responses) go to the logs instead.
"""

from __future__ import annotations

from aiplc_core.kernel.errors import (
    AppError,
    BadRequestError,
    ErrorCode,
    OperationTimeoutError,
    PayloadTooLargeError,
    ServiceUnavailableError,
)


class SourceTooLargeError(PayloadTooLargeError):
    """The Structured Text source is over the compile limit."""


class CompilerUnavailableError(ServiceUnavailableError):
    """The compiler sandbox could not be started (Docker down, image missing)."""


class CompileTimeoutError(OperationTimeoutError):
    """The compile exceeded its wall-clock limit and the container was killed."""


class CompilerCrashedError(AppError):
    """The compiler stopped without producing a result (for example, out of memory)."""

    code = ErrorCode.INTERNAL_ERROR


class ProgramNotDeployableError(BadRequestError):
    """A program that compiles but cannot be packaged for the runtime as it stands."""


class PlcRuntimeError(AppError):
    """Base for OpenPLC runtime failures (named to avoid the built-in ``RuntimeError``)."""

    code = ErrorCode.SERVICE_UNAVAILABLE


class RuntimeUnavailableError(PlcRuntimeError):
    """The runtime did not answer, or refused our credentials."""


class RuntimeUploadError(PlcRuntimeError):
    """The runtime rejected an uploaded program package."""

    code = ErrorCode.BAD_REQUEST


class RuntimeBuildError(PlcRuntimeError):
    """The runtime failed to build an uploaded program. ``logs`` holds its build log."""

    code = ErrorCode.BAD_REQUEST

    def __init__(self, message: str | None = None, *, logs: list[str] | None = None) -> None:
        super().__init__(message)
        self.logs = logs or []


class RuntimeCommandError(PlcRuntimeError):
    """The runtime refused a start or stop command."""

    code = ErrorCode.CONFLICT
