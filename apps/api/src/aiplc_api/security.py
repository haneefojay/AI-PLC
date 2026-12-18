"""Request-level security: the Origin check, caching, client IP resolution and session cookies.

Spec: docs/specs/auth.md §2 (cookies), §3 (cross-site request forgery), §9 (client IP);
docs/specs/api-conventions.md §5 (caching).
"""

from __future__ import annotations

import ipaddress
import json
from datetime import datetime
from urllib.parse import urlsplit

from fastapi import Request, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from aiplc_api.request_id import current_request_id
from aiplc_core.config import Settings
from aiplc_core.db.base import utcnow
from aiplc_core.errors import ERROR_CATALOGUE, ErrorCode
from aiplc_core.logging import get_logger

log = get_logger("aiplc.api.security")

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
UNTRUSTED_ORIGIN = "This request did not come from a trusted origin."
MFA_CHALLENGE_SECONDS = 300


def _origin_of(value: str) -> str | None:
    parts = urlsplit(value)
    if not parts.scheme or not parts.netloc:
        return None
    return f"{parts.scheme}://{parts.netloc}".lower()


class OriginCheckMiddleware:
    """Rejects state-changing requests whose ``Origin`` (or ``Referer``) is not trusted.

    Runs before routing, so no handler sees a cross-site request. Answers with the canonical
    error envelope (403 ``forbidden``).
    """

    def __init__(self, app: ASGIApp, *, trusted_origins: list[str]) -> None:
        self.app = app
        self._trusted = frozenset(o.rstrip("/").lower() for o in trusted_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in UNSAFE_METHODS:
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
        origin = headers.get("origin")
        candidate = _origin_of(origin) if origin and origin != "null" else None
        if candidate is None and "referer" in headers:
            candidate = _origin_of(headers["referer"])
        if candidate in self._trusted:
            await self.app(scope, receive, send)
            return
        log.info("request.untrusted_origin", method=scope["method"], path=scope["path"])
        request_id = current_request_id()  # set by the outer RequestIdMiddleware
        _, _, retryable = ERROR_CATALOGUE[ErrorCode.FORBIDDEN]
        body = json.dumps(
            {
                "error": {
                    "code": ErrorCode.FORBIDDEN.value,
                    "message": UNTRUSTED_ORIGIN,
                    "retryable": retryable,
                    "request_id": request_id,
                    "details": None,
                }
            }
        ).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 403,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})


class NoStoreMiddleware:
    """Adds ``Cache-Control: no-store`` to every HTTP response that does not set its own.

    API responses carry personal data, session state, TOTP secrets and recovery codes, so no
    browser or intermediary may keep a copy (ASVS 5.0 V14.3.2).
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_no_store(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers: list[tuple[bytes, bytes]] = list(message.get("headers", []))
                if not any(name.lower() == b"cache-control" for name, _ in headers):
                    headers.append((b"cache-control", b"no-store"))
                    message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_no_store)


def _in(address: str, networks: list[str]) -> bool:
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    for entry in networks:
        try:
            if ip in ipaddress.ip_network(entry, strict=False):
                return True
        except ValueError:
            continue
    return False


def client_ip(request: Request, trusted_proxies: list[str]) -> str | None:
    """The TCP peer, or the right-most untrusted ``X-Forwarded-For`` hop behind a trusted proxy."""
    peer = request.client.host if request.client else None
    if peer is None or not _in(peer, trusted_proxies):
        return peer
    forwarded = request.headers.get("x-forwarded-for")
    if not forwarded:
        return peer
    hops = [hop.strip() for hop in forwarded.split(",") if hop.strip()]
    for hop in reversed(hops):
        if not _in(hop, trusted_proxies):
            return hop[:45]
    return peer


def set_session_cookie(
    response: Response, settings: Settings, token: str, expires_at: datetime
) -> None:
    max_age = max(0, int((expires_at - utcnow()).total_seconds()))
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=max_age,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        settings.session_cookie_name,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


def set_mfa_cookie(response: Response, settings: Settings, token: str) -> None:
    response.set_cookie(
        settings.mfa_cookie_name,
        token,
        max_age=MFA_CHALLENGE_SECONDS,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


def clear_mfa_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        settings.mfa_cookie_name,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )
