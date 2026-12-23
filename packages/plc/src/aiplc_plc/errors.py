"""Errors raised by the PLC toolchain adapters.

All extend :class:`PlcError`. They carry no HTTP status or API error code: the application maps
each one to its API error where it calls the toolchain (ADR-0017). Messages are safe to show to
users; details that could help an attacker (paths, container ids, raw runtime responses) go to the
logs instead.
"""

from __future__ import annotations


class PlcError(Exception):
    """Base for toolchain errors. ``message`` is safe to show to users."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class SourceTooLargeError(PlcError):
    """The Structured Text source is over the compile limit."""


class CompilerUnavailableError(PlcError):
    """The compiler sandbox could not be started (Docker down, image missing)."""


class CompileTimeoutError(PlcError):
    """The compile exceeded its wall-clock limit and the container was killed."""


class CompilerCrashedError(PlcError):
    """The compiler stopped without producing a result (for example, out of memory)."""


class ProgramNotDeployableError(PlcError):
    """A program that compiles but cannot be packaged for the runtime as it stands."""


class PlcRuntimeError(PlcError):
    """Base for OpenPLC runtime failures (named to avoid the built-in ``RuntimeError``)."""


class RuntimeUnavailableError(PlcRuntimeError):
    """The runtime did not answer, or refused our credentials."""


class RuntimeUploadError(PlcRuntimeError):
    """The runtime rejected an uploaded program package."""


class RuntimeBuildError(PlcRuntimeError):
    """The runtime failed to build an uploaded program. ``logs`` holds its build log.

    ``refusal`` is the build's own first error about the program, or None when the build failed
    for another reason (it ran out of time, memory or disk), which says nothing about the program.
    """

    def __init__(
        self, message: str, *, logs: list[str] | None = None, refusal: str | None = None
    ) -> None:
        super().__init__(message)
        self.logs = logs or []
        self.refusal = refusal


class RuntimeCommandError(PlcRuntimeError):
    """The runtime refused a start or stop command."""
