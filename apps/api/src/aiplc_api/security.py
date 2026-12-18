"""Request-level security: the Origin check and caching.

Spec: docs/specs/auth.md §3 (cross-site request forgery);
docs/specs/api-conventions.md §5 (caching).
"""

from __future__ import annotations

import json
from urllib.parse import urlsplit

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from aiplc_api.request_id import current_request_id
from aiplc_core.kernel.errors import ERROR_CATALOGUE, ErrorCode
from aiplc_core.kernel.logging import get_logger

log = get_logger("aiplc.api.security")

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
UNTRUSTED_ORIGIN = "This request did not come from a trusted origin."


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


# The API serves data, never pages: nothing in a response may run, be framed or be sniffed.
API_CONTENT_SECURITY_POLICY = b"default-src 'none'; frame-ancestors 'none'"


class ResponseHeadersMiddleware:
    """Adds the API's security headers to every HTTP response (docs/specs/auth.md §12.3).

    - ``Cache-Control: no-store`` unless the route set its own: API responses carry personal
      data, session state, TOTP secrets and recovery codes, so no browser or intermediary may
      keep a copy (ASVS 5.0 V14.3.2).
    - ``X-Content-Type-Options: nosniff`` (ASVS V3.4.4).
    - ``Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`` on everything but
      HTML, so a JSON body can never run as a page (V3.4.3). The development-only ``/docs``
      page is HTML and keeps its own scripts.

    The web app's ``/api`` rewrite passes these through: Next.js ``headers()`` does not apply to
    proxied responses, so the API must send them itself.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers: list[tuple[bytes, bytes]] = list(message.get("headers", []))
                names = {name.lower() for name, _ in headers}
                content_type = next(
                    (value for name, value in headers if name.lower() == b"content-type"), b""
                )
                if b"cache-control" not in names:
                    headers.append((b"cache-control", b"no-store"))
                if b"x-content-type-options" not in names:
                    headers.append((b"x-content-type-options", b"nosniff"))
                if b"content-security-policy" not in names and not content_type.startswith(
                    b"text/html"
                ):
                    headers.append((b"content-security-policy", API_CONTENT_SECURITY_POLICY))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)
