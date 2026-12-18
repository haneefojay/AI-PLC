"""Authorisation: default deny, role plus membership checks (docs/specs/organizations.md §2).

- Not a member of the organisation: ``NotFoundError`` (404), so existence is not confirmed.
- A member whose role does not allow the action: ``ForbiddenError`` (403).
"""

from __future__ import annotations

import uuid
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ForbiddenError, NotFoundError
from aiplc_core.modules.organizations.models import Membership, Organization, Role


class Action(StrEnum):
    READ = "read"
    WORK_ON_PROJECTS = "work_on_projects"
    RENAME_ORGANIZATION = "rename_organization"
    MANAGE_MEMBERS = "manage_members"  # invite member/admin, change member<->admin, remove them
    MANAGE_OWNERS = "manage_owners"  # invite owner, grant or remove owner, remove an owner


_ALLOWED: dict[Role, frozenset[Action]] = {
    Role.OWNER: frozenset(Action),
    Role.ADMIN: frozenset(
        {Action.READ, Action.WORK_ON_PROJECTS, Action.RENAME_ORGANIZATION, Action.MANAGE_MEMBERS}
    ),
    Role.MEMBER: frozenset({Action.READ, Action.WORK_ON_PROJECTS}),
}

NOT_FOUND = "Organisation not found."


def is_allowed(role: Role, action: Action) -> bool:
    return action in _ALLOWED.get(role, frozenset())


def require(membership: Membership, action: Action) -> None:
    if not is_allowed(membership.role, action):
        raise ForbiddenError("Your role in this organisation does not allow this.")


async def membership_for(
    db: AsyncSession, user_id: uuid.UUID, organization_id: uuid.UUID
) -> tuple[Organization, Membership]:
    """The organisation and the user's membership in it, or ``NotFoundError``."""
    row = (
        await db.execute(
            select(Organization, Membership)
            .join(Membership, Membership.organization_id == Organization.id)
            .where(Organization.id == organization_id)
            .where(Membership.user_id == user_id)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError(NOT_FOUND)
    return row
