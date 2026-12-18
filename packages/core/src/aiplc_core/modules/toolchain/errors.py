"""The API error each toolchain (``aiplc_plc``) error becomes, translated where this module calls
the toolchain (ADR-0017: engines raise their own errors; the module maps them).

The table keeps the codes and statuses the toolchain errors had when they extended ``AppError``.
"""

from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager

from aiplc_core.kernel.errors import (
    AppError,
    BadRequestError,
    ConflictError,
    OperationTimeoutError,
    PayloadTooLargeError,
    ServiceUnavailableError,
)
from aiplc_plc.errors import (
    CompilerCrashedError,
    CompilerUnavailableError,
    CompileTimeoutError,
    PlcError,
    PlcRuntimeError,
    ProgramNotDeployableError,
    RuntimeBuildError,
    RuntimeCommandError,
    RuntimeUnavailableError,
    RuntimeUploadError,
    SourceTooLargeError,
)

ENGINE_ERRORS: dict[type[PlcError], type[AppError]] = {
    PlcError: AppError,  # internal_error (500)
    SourceTooLargeError: PayloadTooLargeError,
    CompilerUnavailableError: ServiceUnavailableError,
    CompileTimeoutError: OperationTimeoutError,
    CompilerCrashedError: AppError,  # internal_error (500)
    ProgramNotDeployableError: BadRequestError,
    PlcRuntimeError: ServiceUnavailableError,
    RuntimeUnavailableError: ServiceUnavailableError,
    RuntimeUploadError: BadRequestError,
    RuntimeBuildError: BadRequestError,
    RuntimeCommandError: ConflictError,
}


def to_app_error(error: PlcError) -> AppError:
    """The API error for a toolchain error: its own entry, else its nearest mapped base."""
    for cls in type(error).__mro__:
        if cls in ENGINE_ERRORS:
            return ENGINE_ERRORS[cls](error.message)
    raise TypeError(type(error))  # unreachable: PlcError itself is in the table


@contextmanager
def toolchain_errors() -> Generator[None]:
    """Raise toolchain errors from the block as their API errors."""
    try:
        yield
    except PlcError as error:
        raise to_app_error(error) from error
