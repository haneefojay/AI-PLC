"""Every simulator (``aiplc_simulator``) error becomes the API error it was before the engines
stopped extending ``AppError``: same code, status, retryability, message and details (ADR-0017
correction)."""

from __future__ import annotations

import pytest

from aiplc_core.kernel.errors import AppError, ErrorCode
from aiplc_core.modules.plants import ENGINE_ERRORS, simulator_errors, to_app_error
from aiplc_plc.diagnostics import Diagnostic
from aiplc_simulator import errors
from aiplc_simulator.errors import ProgramDoesNotCompileError, SimulatorError

# engine error -> (code, status, retryable), as the simulator errors answered when they were
# ``AppError`` subclasses.
EXPECTED: dict[type[SimulatorError], tuple[ErrorCode, int, bool]] = {
    errors.SimulatorError: (ErrorCode.INTERNAL_ERROR, 500, True),
    errors.ProgramDoesNotCompileError: (ErrorCode.BAD_REQUEST, 400, False),
    errors.PlantNotPolledError: (ErrorCode.SERVICE_UNAVAILABLE, 503, True),
    errors.PlantNotFoundError: (ErrorCode.NOT_FOUND, 404, False),
}

DIAGNOSTIC = Diagnostic(severity="error", line=3, column=5, message="Expected `Semicolon`.")


def _all_subclasses(cls: type[SimulatorError]) -> set[type[SimulatorError]]:
    found = {cls}
    for sub in cls.__subclasses__():
        found |= _all_subclasses(sub)
    return found


def _example(cls: type[SimulatorError]) -> SimulatorError:
    if cls is ProgramDoesNotCompileError:
        return ProgramDoesNotCompileError([DIAGNOSTIC])
    return cls("Something specific happened.")


def test_every_simulator_error_is_mapped_and_expected() -> None:
    engine = {cls for cls in _all_subclasses(SimulatorError) if cls.__module__ == errors.__name__}
    assert engine == set(EXPECTED)
    assert set(ENGINE_ERRORS) == set(EXPECTED)


@pytest.mark.parametrize("engine_error", list(EXPECTED), ids=lambda cls: cls.__name__)
def test_simulator_error_keeps_its_code_status_message_and_details(
    engine_error: type[SimulatorError],
) -> None:
    code, status, retryable = EXPECTED[engine_error]
    cause = _example(engine_error)
    error = to_app_error(cause)
    assert isinstance(error, AppError)
    assert (error.code, error.status, error.retryable) == (code, status, retryable)
    assert error.message == cause.message
    assert error.details == cause.details


def test_a_program_that_does_not_compile_carries_its_diagnostics() -> None:
    error = to_app_error(ProgramDoesNotCompileError([DIAGNOSTIC]))
    assert error.message == "The program does not compile."
    assert error.details == [DIAGNOSTIC.model_dump()]


def test_the_boundary_raises_the_api_error_from_the_engine_error() -> None:
    cause = errors.PlantNotFoundError("There is no plant 'x'.")
    with pytest.raises(AppError) as caught, simulator_errors():
        raise cause
    assert caught.value.code is ErrorCode.NOT_FOUND
    assert caught.value.__cause__ is cause
