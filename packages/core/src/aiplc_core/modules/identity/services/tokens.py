"""Single-use tokens: email verification, password reset and MFA challenges (auth.md §5)."""

from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.modules.identity.models import AuthToken, TokenPurpose

LIFETIMES = {
    TokenPurpose.EMAIL_VERIFICATION: timedelta(hours=24),
    TokenPurpose.PASSWORD_RESET: timedelta(minutes=30),
    TokenPurpose.MFA_CHALLENGE: timedelta(minutes=5),
}
MFA_MAX_FAILED_ATTEMPTS = 5


async def issue(
    db: AsyncSession, user_id: uuid.UUID, purpose: TokenPurpose
) -> tuple[str, AuthToken]:
    """A new token; older unused tokens of the same purpose for this user are revoked."""
    await revoke_all(db, user_id, purpose)
    token = new_token()
    row = AuthToken(
        user_id=user_id,
        purpose=purpose,
        token_hash=hash_token(token),
        expires_at=utcnow() + LIFETIMES[purpose],
    )
    db.add(row)
    await db.flush()
    return token, row


async def find_live(db: AsyncSession, token: str, purpose: TokenPurpose) -> AuthToken | None:
    """The unused, unexpired token row, locked for update, or ``None``."""
    return await db.scalar(
        select(AuthToken)
        .where(AuthToken.token_hash == hash_token(token))
        .where(AuthToken.purpose == purpose)
        .where(AuthToken.used_at.is_(None))
        .where(AuthToken.expires_at > utcnow())
        .with_for_update()
    )


async def consume(db: AsyncSession, token: str, purpose: TokenPurpose) -> AuthToken | None:
    row = await find_live(db, token, purpose)
    if row is not None:
        row.used_at = utcnow()
        await db.flush()
    return row


async def revoke_all(db: AsyncSession, user_id: uuid.UUID, purpose: TokenPurpose) -> None:
    await db.execute(
        update(AuthToken)
        .where(AuthToken.user_id == user_id)
        .where(AuthToken.purpose == purpose)
        .where(AuthToken.used_at.is_(None))
        .values(used_at=utcnow())
    )
