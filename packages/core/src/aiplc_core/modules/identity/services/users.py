"""Users and their sessions as other modules see them (ADR-0017 rules 5 and 6).

Other modules never query or write identity's tables; they call these functions, passing their
own database session so the work stays in one transaction.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.modules.identity.models import User, UserSession
from aiplc_core.modules.identity.services.accounts import normalize_email


async def get_user(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    return await db.get(User, user_id)


async def users_by_ids(db: AsyncSession, user_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, User]:
    ids = set(user_ids)
    if not ids:
        return {}
    return {user.id: user for user in await db.scalars(select(User).where(User.id.in_(ids)))}


async def user_id_by_email(db: AsyncSession, email: str) -> uuid.UUID | None:
    """The id of the account with this address (compared normalised), or ``None``."""
    return await db.scalar(select(User.id).where(User.email_normalized == normalize_email(email)))


def set_display_name(user: User, display_name: str) -> None:
    user.display_name = display_name


def switch_organization(session: UserSession, user: User, organization_id: uuid.UUID) -> None:
    """Switch the session to an organisation and remember it as the user's last one."""
    session.active_organization_id = organization_id
    user.last_active_organization_id = organization_id


def set_session_organization(session: UserSession, organization_id: uuid.UUID) -> None:
    session.active_organization_id = organization_id


async def clear_active_organization(
    db: AsyncSession, user_id: uuid.UUID, organization_id: uuid.UUID
) -> None:
    """The user left the organisation: their sessions and last-used organisation forget it, so
    they fall back to the user's default on the next request."""
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id)
        .where(UserSession.active_organization_id == organization_id)
        .values(active_organization_id=None)
    )
    await db.execute(
        update(User)
        .where(User.id == user_id)
        .where(User.last_active_organization_id == organization_id)
        .values(last_active_organization_id=None)
    )
