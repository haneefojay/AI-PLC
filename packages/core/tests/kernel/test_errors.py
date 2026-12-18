import pytest

from aiplc_core.kernel.errors import (
    ERROR_CATALOGUE,
    AppError,
    ErrorCode,
    NotFoundError,
    RateLimitedError,
    code_for_status,
)


def test_every_code_is_catalogued() -> None:
    assert set(ERROR_CATALOGUE) == set(ErrorCode)


def test_only_transient_errors_are_retryable() -> None:
    retryable = {code for code, (_, _, flag) in ERROR_CATALOGUE.items() if flag}
    assert retryable == {
        ErrorCode.RATE_LIMITED,
        ErrorCode.INTERNAL_ERROR,
        ErrorCode.SERVICE_UNAVAILABLE,
        ErrorCode.TIMEOUT,
    }


@pytest.mark.parametrize(
    ("status", "code"),
    [(404, ErrorCode.NOT_FOUND), (418, ErrorCode.BAD_REQUEST), (502, ErrorCode.INTERNAL_ERROR)],
)
def test_code_for_status(status: int, code: ErrorCode) -> None:
    assert code_for_status(status) is code


def test_app_error_defaults_and_overrides() -> None:
    default = NotFoundError()
    assert (default.status, default.retryable) == (404, False)
    assert default.message == "Not found."
    assert NotFoundError("Run not found.").message == "Run not found."


def test_rate_limited_carries_retry_after() -> None:
    error = RateLimitedError(retry_after_seconds=10)
    assert isinstance(error, AppError)
    assert error.retry_after_seconds == 10
