"""Protocols organizations calls but does not implement (ADR-0017 rule 7).

Modules above organizations (runs) keep per-member data; ``build_modules`` injects what they do
when a membership ends. The default does nothing.
"""

from __future__ import annotations

import uuid
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession


class MembershipEndedHook(Protocol):
    """Called inside the transaction that removes a membership (left or removed), before commit.

    It must not commit: the removal commits once, so it stays atomic.
    """

    async def __call__(
        self, db: AsyncSession, *, user_id: uuid.UUID, organization_id: uuid.UUID
    ) -> None: ...


async def no_membership_ended_hook(
    db: AsyncSession, *, user_id: uuid.UUID, organization_id: uuid.UUID
) -> None:
    return None
