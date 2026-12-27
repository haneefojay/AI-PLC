"""Canonical error envelope (docs/specs/api-conventions.md section 3).

Every error, from validation, routing, the body limit, domain services or an unhandled
exception, leaves the API in the same shape.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from aiplc_api.request_id import HEADER, current_request_id
from aiplc_core.kernel.errors import (
    ERROR_CATALOGUE,
    AppError,
    ErrorCode,
    RateLimitedError,
    code_for_status,
)
from aiplc_core.kernel.http.errors import ErrorBody, ErrorResponse
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.telemetry import report_failure

log = get_logger("aiplc.api.errors")


def error_response(
    request: Request,
    code: ErrorCode,
    *,
    status: int | None = None,
    message: str | None = None,
    details: list[dict[str, Any]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    default_status, default_message, retryable = ERROR_CATALOGUE[code]
    request_id = current_request_id(request.state)
    body = ErrorResponse(
        error=ErrorBody(
            code=code,
            message=message or default_message,
            retryable=retryable,
            request_id=request_id,
            details=details,
        )
    )
    return JSONResponse(
        status_code=status or default_status,
        content=body.model_dump(mode="json"),
        headers={**(headers or {}), HEADER: request_id},
    )


_DENIED_STATUSES = frozenset({401, 403, 404, 429})


async def _app_error(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, AppError):  # handlers are registered per type
        raise exc
    status = ERROR_CATALOGUE[exc.code][0]
    if status in _DENIED_STATUSES:
        # Failed authentication and authorization attempts (ASVS 5.0 V16.3.1, V16.3.2): codes
        # and the route only; the user id, when signed in, comes from the bound log context.
        log.info(
            "request.denied",
            code=exc.code.value,
            status=status,
            method=request.method,
            path=request.url.path,
        )
    headers = None
    if isinstance(exc, RateLimitedError) and exc.retry_after_seconds is not None:
        headers = {"Retry-After": str(exc.retry_after_seconds)}
    return error_response(
        request, exc.code, message=exc.message, details=exc.details, headers=headers
    )


async def _validation_error(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, RequestValidationError):  # handlers are registered per type
        raise exc
    # Never echo the submitted value: it may contain secrets.
    details = [
        {
            "location": list(err.get("loc", ())),
            "message": err.get("msg", ""),
            "type": err.get("type", ""),
        }
        for err in exc.errors()
    ]
    return error_response(request, ErrorCode.VALIDATION_ERROR, details=details)


async def _http_error(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, StarletteHTTPException):  # handlers are registered per type
        raise exc
    code = code_for_status(exc.status_code)
    # Framework messages for these statuses are generic; keep ours, which are consistent.
    return error_response(
        request, code, status=exc.status_code, headers=dict(exc.headers or {}) or None
    )


async def _unhandled_error(request: Request, exc: Exception) -> JSONResponse:
    report_failure("api.unhandled", exc)
    log.error("request.unhandled_error", exc_info=exc)
    return error_response(request, ErrorCode.INTERNAL_ERROR)


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)
    app.add_exception_handler(Exception, _unhandled_error)


class ErrorNormalizationMiddleware:
    """Rewrite non-JSON error responses produced below the exception handlers.

    Starlette's request-body limiter answers 413 with a hard-coded plain-text body that no
    exception handler sees. This middleware turns that, and any other plain error response from
    the framework, into the canonical envelope. JSON error responses pass through untouched.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        rewriting = False

        async def send_normalized(message: Message) -> None:
            nonlocal rewriting
            if message["type"] == "http.response.start":
                status = int(message["status"])
                content_type = MutableHeaders(scope=message).get("content-type", "")
                if status >= 400 and not content_type.startswith("application/json"):
                    rewriting = True
                    response = error_response(
                        Request(scope), code_for_status(status), status=status
                    )
                    await response(scope, receive, send)
                    return
            if rewriting:
                return  # drop the original plain-text body
            await send(message)

        await self.app(scope, receive, send_normalized)
