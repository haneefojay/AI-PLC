"""``X-Request-ID`` handling (docs/specs/api-conventions.md section 2).

A pure ASGI middleware so it wraps every response, including errors raised by other middleware.
"""

from __future__ import annotations

import re
import uuid
from contextvars import ContextVar

import structlog
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

HEADER = "X-Request-ID"
_VALID = re.compile(r"^[A-Za-z0-9._-]{8,128}$")
_current: ContextVar[str | None] = ContextVar("request_id", default=None)


def current_request_id(state: object | None = None) -> str:
    """The id of the request being handled.

    ``state`` is ``request.state``; it is checked first because Starlette sends unhandled-error
    responses from outside this middleware, after the context variable has been reset.
    """
    from_state = getattr(state, "request_id", None) if state is not None else None
    if isinstance(from_state, str):
        return from_state
    return _current.get() or uuid.uuid4().hex


def resolve_request_id(incoming: str | None) -> str:
    """Reuse a well-formed client id, otherwise generate one."""
    if incoming and _VALID.fullmatch(incoming):
        return incoming
    return uuid.uuid4().hex


class RequestIdMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return

        raw = dict(scope.get("headers", [])).get(HEADER.lower().encode())
        request_id = resolve_request_id(raw.decode("latin-1") if raw else None)
        scope.setdefault("state", {})["request_id"] = request_id
        token = _current.set(request_id)
        structlog.contextvars.bind_contextvars(request_id=request_id)

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)[HEADER] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            structlog.contextvars.unbind_contextvars("request_id", "user_id")
            _current.reset(token)
