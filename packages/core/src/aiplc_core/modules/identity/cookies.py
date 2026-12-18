"""Session and MFA-challenge cookies (docs/specs/auth.md §2)."""

from __future__ import annotations

from datetime import datetime

from fastapi import Response

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.db.base import utcnow

MFA_CHALLENGE_SECONDS = 300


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
