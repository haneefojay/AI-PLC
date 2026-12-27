"""Server-side sessions (docs/specs/session-policy.md).

A session token is 32 random bytes handed to the browser in an ``HttpOnly`` cookie; the
database stores only its SHA-256 hash. Every request checks the idle and absolute expiry.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.modules.identity.models import MfaMethod, User, UserSession

RECENT_AUTH_WINDOW = timedelta(minutes=10)
TOUCH_INTERVAL = timedelta(minutes=5)
MAX_LISTED = 100


@dataclass(frozen=True)
class IssuedSession:
    token: str
    session: UserSession


class SessionService:
    def __init__(self, settings: Settings) -> None:
        self._idle = timedelta(seconds=settings.session_idle_timeout_seconds)
        self._absolute = timedelta(seconds=settings.session_absolute_lifetime_seconds)

    async def create(
        self,
        db: AsyncSession,
        user: User,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID | None,
        mfa_method: MfaMethod | None = None,
    ) -> IssuedSession:
        """A new session after a full sign-in, which counts as a recent authentication."""
        now = utcnow()
        token = new_token()
        absolute = now + self._absolute
        session = UserSession(
            user_id=user.id,
            token_hash=hash_token(token),
            active_organization_id=organization_id,
            created_at=now,
            last_seen_at=now,
            idle_expires_at=min(now + self._idle, absolute),
            absolute_expires_at=absolute,
            recent_auth_at=now,
            mfa_verified_at=None if mfa_method is None else now,
            mfa_method=mfa_method,
            ip_address=meta.ip_address,
            user_agent=meta.short_user_agent,
        )
        db.add(session)
        await db.flush()
        return IssuedSession(token, session)

    async def resolve(self, db: AsyncSession, token: str) -> tuple[UserSession, User] | None:
        """The live session and user for a token, or ``None``. Extends the idle expiry."""
        row = (
            await db.execute(
                select(UserSession, User)
                .join(User, User.id == UserSession.user_id)
                .where(UserSession.token_hash == hash_token(token))
                .where(UserSession.revoked_at.is_(None))
            )
        ).one_or_none()
        if row is None:
            return None
        session, user = row
        if user.deletion_due or user.suspended_at is not None:
            return None
        now = utcnow()
        if now >= session.idle_expires_at or now >= session.absolute_expires_at:
            return None
        if now - session.last_seen_at >= TOUCH_INTERVAL:
            session.last_seen_at = now
            session.idle_expires_at = min(now + self._idle, session.absolute_expires_at)
            await db.commit()
        return session, user

    async def rotate(self, db: AsyncSession, session: UserSession) -> str:
        """Issue a new token for this session (after a privilege change); the old one dies."""
        token = new_token()
        session.token_hash = hash_token(token)
        await db.flush()
        return token

    def mark_recent_auth(self, session: UserSession) -> None:
        session.recent_auth_at = utcnow()

    def mark_mfa_verified(self, session: UserSession, method: MfaMethod) -> None:
        """The second factor was entered on this session just now (also a recent authentication)."""
        session.recent_auth_at = session.mfa_verified_at = utcnow()
        session.mfa_method = method.value

    async def forget_mfa(self, db: AsyncSession, user_id: uuid.UUID) -> None:
        """The second factor was removed: no session of the user has proved one any more."""
        await db.execute(
            update(UserSession)
            .where(UserSession.user_id == user_id)
            .where(UserSession.mfa_verified_at.is_not(None))
            .values(mfa_verified_at=None, mfa_method=None)
        )

    @staticmethod
    def admin_deadlines(session: UserSession) -> tuple[datetime | None, datetime | None]:
        """ADR-0018 §2. Callers check role and MFA enrolment separately."""
        proof = session.mfa_verified_at
        if proof is None:
            return None, None
        now = utcnow()
        read = proof + timedelta(minutes=30)
        write = proof + timedelta(minutes=10)
        return (
            read if read > now else None,
            write if session.mfa_method == "totp" and write > now else None,
        )

    @staticmethod
    def recent_mfa_expires_at(session: UserSession) -> datetime | None:
        if session.mfa_verified_at is None:
            return None
        expires = session.mfa_verified_at + RECENT_AUTH_WINDOW
        return expires if expires > utcnow() else None

    @staticmethod
    def recent_auth_expires_at(session: UserSession) -> datetime | None:
        if session.recent_auth_at is None:
            return None
        expires = session.recent_auth_at + RECENT_AUTH_WINDOW
        return expires if expires > utcnow() else None

    async def revoke(self, db: AsyncSession, session: UserSession) -> None:
        if session.revoked_at is None:
            session.revoked_at = utcnow()
            await db.flush()

    async def revoke_by_token(self, db: AsyncSession, token: str) -> UserSession | None:
        session = await db.scalar(
            select(UserSession)
            .where(UserSession.token_hash == hash_token(token))
            .where(UserSession.revoked_at.is_(None))
        )
        if session is not None:
            await self.revoke(db, session)
        return session

    async def revoke_all(
        self, db: AsyncSession, user_id: uuid.UUID, *, except_id: uuid.UUID | None = None
    ) -> int:
        stmt = (
            update(UserSession)
            .where(UserSession.user_id == user_id)
            .where(UserSession.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
        if except_id is not None:
            stmt = stmt.where(UserSession.id != except_id)
        result = await db.execute(stmt)
        return int(getattr(result, "rowcount", 0) or 0)

    async def list_active(self, db: AsyncSession, user_id: uuid.UUID) -> list[UserSession]:
        now = utcnow()
        rows = await db.scalars(
            select(UserSession)
            .where(UserSession.user_id == user_id)
            .where(UserSession.revoked_at.is_(None))
            .where(UserSession.idle_expires_at > now)
            .where(UserSession.absolute_expires_at > now)
            .order_by(UserSession.id.desc())
            .limit(MAX_LISTED)
        )
        return list(rows)

    async def get_active(
        self, db: AsyncSession, user_id: uuid.UUID, session_id: uuid.UUID
    ) -> UserSession | None:
        session = await db.get(UserSession, session_id)
        if session is None or session.user_id != user_id or session.revoked_at is not None:
            return None
        return session
