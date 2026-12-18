"""Who is asking, from where: request metadata shared by every module.

Spec: docs/specs/auth.md §9 (client IP).
"""

from __future__ import annotations

import ipaddress
from dataclasses import dataclass

from fastapi import Request

MAX_USER_AGENT = 256


@dataclass(frozen=True)
class RequestMeta:
    """Who is asking, from where: the client IP and user agent of the request."""

    ip_address: str | None = None
    user_agent: str | None = None

    @property
    def short_user_agent(self) -> str | None:
        return self.user_agent[:MAX_USER_AGENT] if self.user_agent else None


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
