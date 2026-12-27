"""Protocols identity calls but does not implement (ADR-0017 rule 7).

Identity sits below organizations, so it cannot import it. ``build_modules`` injects the
organizations implementations; the defaults here do nothing.
"""

from __future__ import annotations

import uuid
from enum import StrEnum
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.identity.models import User


class UserRegisteredHook(Protocol):
    """Called inside the registration transaction, after the user row is flushed.

    Returns the organisation the new user starts in (their personal organisation), or ``None``.
    It must not commit: registration commits once, so it stays atomic.
    """

    async def __call__(
        self, uow: UnitOfWork, *, user: User, meta: RequestMeta
    ) -> uuid.UUID | None: ...


class ActiveOrganizationResolver(Protocol):
    """The organisation a new session starts in, or ``None``."""

    async def __call__(self, db: AsyncSession, user: User) -> uuid.UUID | None: ...


async def no_registration_hook(
    uow: UnitOfWork, *, user: User, meta: RequestMeta
) -> uuid.UUID | None:
    return None


async def no_active_organization(db: AsyncSession, user: User) -> uuid.UUID | None:
    return None


class PlatformRole(StrEnum):
    SUPPORT = "support"
    ADMINISTRATOR = "administrator"


class PlatformRoleResolver(Protocol):
    """Read the current role in the caller's transaction (ADR-0018)."""

    async def __call__(self, db: AsyncSession, user_id: uuid.UUID) -> PlatformRole | None: ...
