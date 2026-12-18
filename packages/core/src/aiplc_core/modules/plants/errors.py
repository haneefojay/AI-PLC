"""The API error each simulator (``aiplc_simulator``) error becomes, translated where this module
calls the simulator (ADR-0017: engines raise their own errors; the module maps them).

The table keeps the codes and statuses the simulator errors had when they extended ``AppError``.
"""

from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager

from aiplc_core.kernel.errors import (
    AppError,
    BadRequestError,
    NotFoundError,
    ServiceUnavailableError,
)
from aiplc_simulator.errors import (
    PlantNotFoundError,
    PlantNotPolledError,
    ProgramDoesNotCompileError,
    SimulatorError,
)

ENGINE_ERRORS: dict[type[SimulatorError], type[AppError]] = {
    SimulatorError: AppError,  # internal_error (500)
    ProgramDoesNotCompileError: BadRequestError,
    PlantNotPolledError: ServiceUnavailableError,
    PlantNotFoundError: NotFoundError,
}


def to_app_error(error: SimulatorError) -> AppError:
    """The API error for a simulator error: its own entry, else its nearest mapped base."""
    for cls in type(error).__mro__:
        if cls in ENGINE_ERRORS:
            return ENGINE_ERRORS[cls](error.message, details=error.details)
    raise TypeError(type(error))  # unreachable: SimulatorError itself is in the table


@contextmanager
def simulator_errors() -> Generator[None]:
    """Raise simulator errors from the block as their API errors."""
    try:
        yield
    except SimulatorError as error:
        raise to_app_error(error) from error
