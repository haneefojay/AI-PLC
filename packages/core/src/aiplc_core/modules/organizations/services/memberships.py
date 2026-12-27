"""Memberships: listing members, changing roles, removing members and leaving
(docs/specs/organizations.md).

Membership changes lock the organisation row, so two concurrent changes cannot both remove
the last owner.
"""

from __future__ import annotations

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError, NotFoundError
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record
from aiplc_core.modules.identity import (
    User,
    clear_active_organization,
    get_user,
    pending_ids,
    users_by_ids,
)
from aiplc_core.modules.organizations.audit import AuditType
from aiplc_core.modules.organizations.authz import Action, membership_for, require
from aiplc_core.modules.organizations.hooks import MembershipEndedHook, no_membership_ended_hook
from aiplc_core.modules.organizations.models import Membership, Organization, Role

MEMBER_NOT_FOUND = "Member not found."
LAST_OWNER = "An organisation needs at least one owner. Make someone else an owner first."


async def _lock_organization(db: AsyncSession, organization_id: uuid.UUID) -> None:
    await db.execute(
        select(Organization.id).where(Organization.id == organization_id).with_for_update()
    )


async def available_owners(
    db: AsyncSession, organization_id: uuid.UUID, excluding: uuid.UUID
) -> set[uuid.UUID]:
    owners = list(
        await db.scalars(
            select(Membership.user_id).where(
                Membership.organization_id == organization_id,
                Membership.role == Role.OWNER,
                Membership.user_id != excluding,
            )
        )
    )
    return set(owners) - await pending_ids(db, owners)


class MembershipService:
    def __init__(self, on_membership_ended: MembershipEndedHook = no_membership_ended_hook) -> None:
        self._on_membership_ended = on_membership_ended

    async def list_members(
        self,
        db: AsyncSession,
        *,
        user: User,
        organization_id: uuid.UUID,
        limit: int,
        cursor: str | None,
    ) -> Page[tuple[Membership, User]]:
        await membership_for(db, user.id, organization_id)
        stmt = select(Membership).where(Membership.organization_id == organization_id)
        after = decode_cursor(cursor)
        if after is not None:
            stmt = stmt.where(Membership.id < after)
        memberships = list(await db.scalars(stmt.order_by(Membership.id.desc()).limit(limit + 1)))
        users = await users_by_ids(db, (m.user_id for m in memberships))
        rows = [(m, users[m.user_id]) for m in memberships if m.user_id in users]
        items = rows[:limit]
        has_more = len(rows) > limit
        return Page(items, encode_cursor(items[-1][0].id) if has_more and items else None)

    async def _target(
        self, db: AsyncSession, organization_id: uuid.UUID, user_id: uuid.UUID
    ) -> tuple[Membership, User]:
        membership = await db.scalar(
            select(Membership)
            .where(Membership.organization_id == organization_id)
            .where(Membership.user_id == user_id)
        )
        user = await get_user(db, user_id) if membership is not None else None
        if membership is None or user is None:
            raise NotFoundError(MEMBER_NOT_FOUND)
        return membership, user

    async def change_role(
        self,
        uow: UnitOfWork,
        *,
        actor: User,
        organization_id: uuid.UUID,
        target_user_id: uuid.UUID,
        role: Role,
        meta: RequestMeta,
    ) -> tuple[Membership, User]:
        db = uow.session
        _, mine = await membership_for(db, actor.id, organization_id)
        await _lock_organization(db, organization_id)
        target, target_user = await self._target(db, organization_id, target_user_id)
        owners_involved = Role.OWNER in (target.role, role)
        require(mine, Action.MANAGE_OWNERS if owners_involved else Action.MANAGE_MEMBERS)
        if target.role == role:
            return target, target_user
        if target.role is Role.OWNER and not await available_owners(
            db, organization_id, target_user_id
        ):
            raise ConflictError(LAST_OWNER)
        old = target.role
        target.role = role
        record(
            db,
            AuditType.MEMBER_ROLE_CHANGED,
            meta,
            actor_user_id=actor.id,
            organization_id=organization_id,
            subject_user_id=target_user_id,
            details={"from": old.value, "to": role.value},
        )
        await uow.commit()
        return target, target_user

    async def remove(
        self,
        uow: UnitOfWork,
        *,
        actor: User,
        organization_id: uuid.UUID,
        target_user_id: uuid.UUID,
        meta: RequestMeta,
    ) -> None:
        db = uow.session
        organization, mine = await membership_for(db, actor.id, organization_id)
        await _lock_organization(db, organization_id)
        leaving = target_user_id == actor.id
        target, _ = (
            (mine, actor) if leaving else await self._target(db, organization_id, target_user_id)
        )
        if organization.personal:
            raise ConflictError("You cannot leave your personal organisation.")
        if not leaving:
            require(
                mine, Action.MANAGE_OWNERS if target.role is Role.OWNER else Action.MANAGE_MEMBERS
            )
        if target.role is Role.OWNER and not await available_owners(
            db, organization_id, target_user_id
        ):
            raise ConflictError(LAST_OWNER)
        await db.execute(delete(Membership).where(Membership.id == target.id))
        # Sessions working in this organisation fall back to the user's default next request.
        await clear_active_organization(db, target_user_id, organization_id)
        # Per-member data of the modules above (program drafts, runs.md section 1a).
        await self._on_membership_ended(db, user_id=target_user_id, organization_id=organization_id)
        record(
            db,
            AuditType.MEMBER_LEFT if leaving else AuditType.MEMBER_REMOVED,
            meta,
            actor_user_id=actor.id,
            organization_id=organization_id,
            subject_user_id=target_user_id,
            details={"role": target.role.value},
        )
        await uow.commit()
