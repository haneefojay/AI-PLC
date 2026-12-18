"""Every toolchain (``aiplc_plc``) error becomes the API error it was before the engines stopped
extending ``AppError``: same code, status, retryability and message (ADR-0017 correction)."""

from __future__ import annotations

import pytest

from aiplc_core.kernel.errors import AppError, ErrorCode
from aiplc_core.modules.toolchain import ENGINE_ERRORS, to_app_error, toolchain_errors
from aiplc_plc import errors
from aiplc_plc.errors import CompilerUnavailableError, CompileTimeoutError, PlcError

# engine error -> (code, status, retryable), as the toolchain errors answered when they were
# ``AppError`` subclasses.
EXPECTED: dict[type[PlcError], tuple[ErrorCode, int, bool]] = {
    errors.PlcError: (ErrorCode.INTERNAL_ERROR, 500, True),
    errors.SourceTooLargeError: (ErrorCode.PAYLOAD_TOO_LARGE, 413, False),
    errors.CompilerUnavailableError: (ErrorCode.SERVICE_UNAVAILABLE, 503, True),
    errors.CompileTimeoutError: (ErrorCode.TIMEOUT, 504, True),
    errors.CompilerCrashedError: (ErrorCode.INTERNAL_ERROR, 500, True),
    errors.ProgramNotDeployableError: (ErrorCode.BAD_REQUEST, 400, False),
    errors.PlcRuntimeError: (ErrorCode.SERVICE_UNAVAILABLE, 503, True),
    errors.RuntimeUnavailableError: (ErrorCode.SERVICE_UNAVAILABLE, 503, True),
    errors.RuntimeUploadError: (ErrorCode.BAD_REQUEST, 400, False),
    errors.RuntimeBuildError: (ErrorCode.BAD_REQUEST, 400, False),
    errors.RuntimeCommandError: (ErrorCode.CONFLICT, 409, False),
}


def _all_subclasses(cls: type[PlcError]) -> set[type[PlcError]]:
    found = {cls}
    for sub in cls.__subclasses__():
        found |= _all_subclasses(sub)
    return found


def test_every_toolchain_error_is_mapped_and_expected() -> None:
    engine = {cls for cls in _all_subclasses(PlcError) if cls.__module__ == errors.__name__}
    assert engine == set(EXPECTED)
    assert set(ENGINE_ERRORS) == set(EXPECTED)


@pytest.mark.parametrize("engine_error", list(EXPECTED), ids=lambda cls: cls.__name__)
def test_toolchain_error_keeps_its_code_status_and_message(engine_error: type[PlcError]) -> None:
    code, status, retryable = EXPECTED[engine_error]
    error = to_app_error(engine_error("Something specific happened."))
    assert isinstance(error, AppError)
    assert (error.code, error.status, error.retryable) == (code, status, retryable)
    assert error.message == "Something specific happened."
    assert error.details is None


def test_timeout_is_504_and_retryable() -> None:
    # Moved from aiplc_plc's test_compiler.py::test_timeout_becomes_a_timeout_error.
    error = to_app_error(CompileTimeoutError("Compilation did not finish within 10 seconds."))
    assert error.status == 504
    assert error.retryable is True


def test_compiler_unavailable_is_503() -> None:
    # Moved from aiplc_plc's test_compiler.py::test_docker_missing_means_compiler_unavailable.
    assert to_app_error(CompilerUnavailableError("The compiler is unavailable.")).status == 503


def test_the_boundary_raises_the_api_error_from_the_engine_error() -> None:
    cause = CompileTimeoutError("Compilation did not finish within 10 seconds.")
    with pytest.raises(AppError) as caught, toolchain_errors():
        raise cause
    assert caught.value.code is ErrorCode.TIMEOUT
    assert caught.value.__cause__ is cause
