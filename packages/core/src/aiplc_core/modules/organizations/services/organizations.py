"""Organisations: personal and team organisations, and the hooks identity calls
(docs/specs/organizations.md).
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError, EmailNotVerifiedError
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record
from aiplc_core.modules.identity import User
from aiplc_core.modules.organizations.audit import AuditType
from aiplc_core.modules.organizations.authz import Action, membership_for, require
from aiplc_core.modules.organizations.models import Membership, Organization, Role


def require_verified(user: User) -> None:
    if user.email_verified_at is None:
        raise EmailNotVerifiedError()


async def create_personal_organization(
    uow: UnitOfWork, *, user: User, meta: RequestMeta
) -> uuid.UUID:
    """Identity's ``UserRegisteredHook``: the new user's personal organisation and their owner
    membership, in the registration transaction (registration commits)."""
    db = uow.session
    organization = Organization(name=user.display_name[:80], personal=True)
    db.add(organization)
    await db.flush()
    db.add(Membership(organization_id=organization.id, user_id=user.id, role=Role.OWNER))
    record(
        db,
        AuditType.ORG_CREATED,
        meta,
        actor_user_id=user.id,
        organization_id=organization.id,
        details={"personal": True},
    )
    return organization.id


async def default_organization_id(db: AsyncSession, user: User) -> uuid.UUID | None:
    """The organisation a new session starts in: the last one used, else the personal one."""
    rows = (
        await db.execute(
            select(Membership.organization_id, Organization.personal)
            .join(Organization, Organization.id == Membership.organization_id)
            .where(Membership.user_id == user.id)
            .order_by(Membership.id)
        )
    ).all()
    org_ids = [org_id for org_id, _ in rows]
    if user.last_active_organization_id in org_ids:
        return user.last_active_organization_id
    personal = [org_id for org_id, is_personal in rows if is_personal]
    return personal[0] if personal else (org_ids[0] if org_ids else None)


class OrganizationService:
    async def create_team(
        self, uow: UnitOfWork, *, user: User, name: str, meta: RequestMeta
    ) -> tuple[Organization, Membership]:
        require_verified(user)
        db = uow.session
        organization = Organization(name=name.strip(), personal=False)
        db.add(organization)
        await db.flush()
        membership = Membership(organization_id=organization.id, user_id=user.id, role=Role.OWNER)
        db.add(membership)
        record(
            db,
            AuditType.ORG_CREATED,
            meta,
            actor_user_id=user.id,
            organization_id=organization.id,
            details={"personal": False},
        )
        await uow.commit()
        return organization, membership

    async def rename(
        self,
        uow: UnitOfWork,
        *,
        user: User,
        organization_id: uuid.UUID,
        name: str,
        meta: RequestMeta,
    ) -> tuple[Organization, Membership]:
        db = uow.session
        organization, membership = await membership_for(db, user.id, organization_id)
        require(membership, Action.RENAME_ORGANIZATION)
        if organization.personal:
            raise ConflictError("Personal organisations are named after their owner.")
        old = organization.name
        organization.name = name.strip()
        record(
            db,
            AuditType.ORG_RENAMED,
            meta,
            actor_user_id=user.id,
            organization_id=organization.id,
            details={"from": old, "to": organization.name},
        )
        await uow.commit()
        return organization, membership
