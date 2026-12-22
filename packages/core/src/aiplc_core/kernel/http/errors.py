"""The error envelope's response models and OpenAPI entries (docs/specs/api-conventions.md §3).

The exception handlers that produce the envelope live in the API app (``aiplc_api.errors``); the
models live here so every module's routes can document their errors.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from aiplc_core.kernel.errors import ErrorCode


class ErrorBody(BaseModel):
    code: ErrorCode
    message: str
    retryable: bool
    request_id: str
    details: list[dict[str, Any]] | None = None


class ErrorResponse(BaseModel):
    """The body of every error response."""

    error: ErrorBody


# Documented on every operation so generated clients know the error shape.
ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    422: {"model": ErrorResponse, "description": "Validation error"},
    "default": {"model": ErrorResponse, "description": "Error (see docs/specs/api-conventions.md)"},
}


_RESPONSE_DESCRIPTIONS = {
    400: "The link is invalid or has expired (`invalid_token`)",
    401: "Not signed in, or wrong credentials (`unauthorized`, `invalid_credentials`)",
    403: "Not allowed: role, unverified email, step-up needed, or untrusted origin",
    404: "Not found (also: another organisation's resource)",
    409: "Conflicts with the current state",
    413: "Too large (`payload_too_large`)",
    422: "Invalid input, including password rules",
    429: "Too many attempts; see Retry-After",
}


def responses_for(*codes: int) -> dict[int | str, dict[str, Any]]:
    """OpenAPI ``responses`` entries for a route's error statuses, all with the envelope."""
    return {
        code: {"model": ErrorResponse, "description": _RESPONSE_DESCRIPTIONS[code]}
        for code in codes
    }
