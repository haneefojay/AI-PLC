"""Errors raised by the simulator. All extend :class:`SimulatorError`.

They carry no HTTP status or API error code: the application maps each one to its API error where
it calls the simulator (ADR-0017). Messages are safe to show to users.
"""

from __future__ import annotations

from typing import Any

from aiplc_plc.diagnostics import Diagnostic


class SimulatorError(Exception):
    """Base for simulator errors. ``message`` is safe to show to users; ``details`` are too."""

    def __init__(self, message: str, *, details: list[dict[str, Any]] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details


class ProgramDoesNotCompileError(SimulatorError):
    """The program has compile errors, so it cannot run. ``diagnostics`` holds them."""

    def __init__(self, diagnostics: list[Diagnostic]) -> None:
        super().__init__(
            "The program does not compile.",
            details=[diagnostic.model_dump() for diagnostic in diagnostics],
        )
        self.diagnostics = diagnostics


class PlantNotPolledError(SimulatorError):
    """The PLC never polled the plant, so the run cannot be judged. Never a pass."""


class PlantNotFoundError(SimulatorError):
    """No plant, scenario or reference trace with that id."""
