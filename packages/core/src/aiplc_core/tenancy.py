"""Organisations, memberships and invitations (docs/specs/organizations.md).

Membership changes lock the organisation row, so two concurrent changes cannot both remove
the last owner.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from enum import StrEnum

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.authz import Action, membership_for, require
from aiplc_core.db.models import Invitation, Membership, Organization, Role
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import SecretBox, hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import (
    ConflictError,
    EmailNotVerifiedError,
    InvalidTokenError,
    NotFoundError,
    RateLimitedError,
)
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.mail.outbox import Template, queue_email
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.kernel.ratelimit import RateLimiter, Window
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record
from aiplc_core.modules.identity import User, UserSession, normalize_email


class AuditType(StrEnum):
    ORG_CREATED = "org.created"
    ORG_RENAMED = "org.renamed"
    MEMBER_ROLE_CHANGED = "org.member.role_changed"
    MEMBER_REMOVED = "org.member.removed"
    MEMBER_LEFT = "org.member.left"
    INVITATION_CREATED = "org.invitation.created"
    INVITATION_REVOKED = "org.invitation.revoked"
    INVITATION_ACCEPTED = "org.invitation.accepted"


INVITATION_LIFETIME = timedelta(days=7)
INVITE_ACTOR = Window(limit=30, seconds=3600)
TOKEN_IP = Window(limit=30, seconds=600)
MEMBER_NOT_FOUND = "Member not found."
INVITATION_NOT_FOUND = "Invitation not found."
PERSONAL = "Personal organisations cannot have other members."
LAST_OWNER = "An organisation needs at least one owner. Make someone else an owner first."


def _require_verified(user: User) -> None:
    if user.email_verified_at is None:
        raise EmailNotVerifiedError()


async def _lock_organization(db: AsyncSession, organization_id: uuid.UUID) -> None:
    await db.execute(
        select(Organization.id).where(Organization.id == organization_id).with_for_update()
    )


async def _owner_count(db: AsyncSession, organization_id: uuid.UUID) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(Membership)
        .where(Membership.organization_id == organization_id)
        .where(Membership.role == Role.OWNER)
    )
    return int(count or 0)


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
        _require_verified(user)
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


class MembershipService:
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
        stmt = (
            select(Membership, User)
            .join(User, User.id == Membership.user_id)
            .where(Membership.organization_id == organization_id)
        )
        after = decode_cursor(cursor)
        if after is not None:
            stmt = stmt.where(Membership.id < after)
        result = await db.execute(stmt.order_by(Membership.id.desc()).limit(limit + 1))
        rows = [(membership, user) for membership, user in result]
        items = rows[:limit]
        has_more = len(rows) > limit
        return Page(items, encode_cursor(items[-1][0].id) if has_more and items else None)

    async def _target(
        self, db: AsyncSession, organization_id: uuid.UUID, user_id: uuid.UUID
    ) -> tuple[Membership, User]:
        row = (
            await db.execute(
                select(Membership, User)
                .join(User, User.id == Membership.user_id)
                .where(Membership.organization_id == organization_id)
                .where(Membership.user_id == user_id)
            )
        ).one_or_none()
        if row is None:
            raise NotFoundError(MEMBER_NOT_FOUND)
        return row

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
        if target.role is Role.OWNER and await _owner_count(db, organization_id) <= 1:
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
        if target.role is Role.OWNER and await _owner_count(db, organization_id) <= 1:
            raise ConflictError(LAST_OWNER)
        await db.execute(delete(Membership).where(Membership.id == target.id))
        # Sessions working in this organisation fall back to the user's default next request.
        await db.execute(
            update(UserSession)
            .where(UserSession.user_id == target_user_id)
            .where(UserSession.active_organization_id == organization_id)
            .values(active_organization_id=None)
        )
        await db.execute(
            update(User)
            .where(User.id == target_user_id)
            .where(User.last_active_organization_id == organization_id)
            .values(last_active_organization_id=None)
        )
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


class InvitationService:
    def __init__(self, settings: Settings, *, limiter: RateLimiter, box: SecretBox) -> None:
        self._settings = settings
        self._limiter = limiter
        self._box = box

    @staticmethod
    def _pending():
        now = utcnow()
        return (
            Invitation.accepted_at.is_(None)
            & Invitation.revoked_at.is_(None)
            & (Invitation.expires_at > now)
        )

    async def create(
        self,
        uow: UnitOfWork,
        *,
        actor: User,
        organization_id: uuid.UUID,
        email: str,
        role: Role,
        meta: RequestMeta,
    ) -> Invitation:
        db = uow.session
        organization, mine = await membership_for(db, actor.id, organization_id)
        require(mine, Action.MANAGE_OWNERS if role is Role.OWNER else Action.MANAGE_MEMBERS)
        if organization.personal:
            raise ConflictError(PERSONAL)
        _require_verified(actor)
        retry = await self._limiter.hit("invite_actor", str(actor.id), INVITE_ACTOR)
        if retry is not None:
            raise RateLimitedError(
                "Too many invitations. Try again later.", retry_after_seconds=retry
            )
        email_key = normalize_email(email)
        already = await db.scalar(
            select(Membership.id)
            .join(User, User.id == Membership.user_id)
            .where(Membership.organization_id == organization_id)
            .where(User.email_normalized == email_key)
        )
        if already is not None:
            raise ConflictError("This person is already a member.")
        # Expired invitations no longer count as pending.
        await db.execute(
            update(Invitation)
            .where(Invitation.organization_id == organization_id)
            .where(Invitation.email_normalized == email_key)
            .where(Invitation.accepted_at.is_(None))
            .where(Invitation.revoked_at.is_(None))
            .where(Invitation.expires_at <= utcnow())
            .values(revoked_at=utcnow())
        )
        token = new_token()
        invitation = Invitation(
            organization_id=organization_id,
            email=email.strip(),
            email_normalized=email_key,
            role=role,
            token_hash=hash_token(token),
            invited_by_user_id=actor.id,
            expires_at=utcnow() + INVITATION_LIFETIME,
        )
        db.add(invitation)
        try:
            await db.flush()
        except IntegrityError as exc:
            await uow.rollback()
            raise ConflictError(
                "An invitation for this address is already pending. Revoke it first."
            ) from exc
        base = self._settings.web_base_url.rstrip("/")
        queue_email(
            uow,
            self._box,
            template=Template.INVITATION,
            to=invitation.email,
            send_key=f"{Template.INVITATION.value}:{invitation.id}",
            context={
                "inviter_name": actor.display_name,
                "organization_name": organization.name,
                "role": role.value,
                "link": f"{base}/invitations/accept#token={token}",
                "expires_in": "7 days",
            },
        )
        record(
            db,
            AuditType.INVITATION_CREATED,
            meta,
            actor_user_id=actor.id,
            organization_id=organization_id,
            details={"invitation_id": str(invitation.id), "role": role.value},
        )
        await uow.commit()
        return invitation

    async def list_pending(
        self,
        db: AsyncSession,
        *,
        actor: User,
        organization_id: uuid.UUID,
        limit: int,
        cursor: str | None,
    ) -> Page[Invitation]:
        _, mine = await membership_for(db, actor.id, organization_id)
        require(mine, Action.MANAGE_MEMBERS)
        stmt = (
            select(Invitation)
            .where(Invitation.organization_id == organization_id)
            .where(self._pending())
        )
        after = decode_cursor(cursor)
        if after is not None:
            stmt = stmt.where(Invitation.id < after)
        rows = list(await db.scalars(stmt.order_by(Invitation.id.desc()).limit(limit + 1)))
        items = rows[:limit]
        return Page(items, encode_cursor(items[-1].id) if len(rows) > limit and items else None)

    async def revoke(
        self,
        uow: UnitOfWork,
        *,
        actor: User,
        organization_id: uuid.UUID,
        invitation_id: uuid.UUID,
        meta: RequestMeta,
    ) -> None:
        db = uow.session
        _, mine = await membership_for(db, actor.id, organization_id)
        require(mine, Action.MANAGE_MEMBERS)
        invitation = await db.scalar(
            select(Invitation)
            .where(Invitation.id == invitation_id)
            .where(Invitation.organization_id == organization_id)
            .where(self._pending())
        )
        if invitation is None:
            raise NotFoundError(INVITATION_NOT_FOUND)
        invitation.revoked_at = utcnow()
        record(
            db,
            AuditType.INVITATION_REVOKED,
            meta,
            actor_user_id=actor.id,
            organization_id=organization_id,
            details={"invitation_id": str(invitation.id)},
        )
        await uow.commit()

    async def accept(
        self, uow: UnitOfWork, *, user: User, token: str, meta: RequestMeta
    ) -> tuple[Organization, Membership]:
        if meta.ip_address:
            retry = await self._limiter.hit("token_ip", meta.ip_address, TOKEN_IP)
            if retry is not None:
                raise RateLimitedError(
                    "Too many attempts. Try again later.", retry_after_seconds=retry
                )
        _require_verified(user)
        db = uow.session
        invitation = await db.scalar(
            select(Invitation)
            .where(Invitation.token_hash == hash_token(token))
            .where(self._pending())
            .with_for_update()
        )
        # Someone else's invitation gets the same answer as a bad token.
        if invitation is None or invitation.email_normalized != user.email_normalized:
            raise InvalidTokenError()
        organization = await db.get(Organization, invitation.organization_id)
        if organization is None:
            raise InvalidTokenError()
        invitation.accepted_at = utcnow()
        invitation.accepted_by_user_id = user.id
        membership = await db.scalar(
            select(Membership)
            .where(Membership.organization_id == organization.id)
            .where(Membership.user_id == user.id)
        )
        if membership is None:
            membership = Membership(
                organization_id=organization.id, user_id=user.id, role=invitation.role
            )
            db.add(membership)
        record(
            db,
            AuditType.INVITATION_ACCEPTED,
            meta,
            actor_user_id=user.id,
            organization_id=organization.id,
            subject_user_id=user.id,
            details={"invitation_id": str(invitation.id), "role": invitation.role.value},
        )
        await uow.commit()
        return organization, membership
