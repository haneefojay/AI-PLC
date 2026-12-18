"""Errors raised by the simulator. They extend :class:`aiplc_core.kernel.errors.AppError`."""

from __future__ import annotations

from aiplc_core.kernel.errors import AppError, BadRequestError, ErrorCode, NotFoundError
from aiplc_plc.diagnostics import Diagnostic


class ProgramDoesNotCompileError(BadRequestError):
    """The program has compile errors, so it cannot run. ``diagnostics`` holds them."""

    def __init__(self, diagnostics: list[Diagnostic]) -> None:
        super().__init__(
            "The program does not compile.",
            details=[diagnostic.model_dump() for diagnostic in diagnostics],
        )
        self.diagnostics = diagnostics


class PlantNotPolledError(AppError):
    """The PLC never polled the plant, so the run cannot be judged. Never a pass."""

    code = ErrorCode.SERVICE_UNAVAILABLE


class PlantNotFoundError(NotFoundError):
    """No plant, scenario or reference trace with that id."""
