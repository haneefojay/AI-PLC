"""Invitations: inviting by email, listing, revoking and accepting
(docs/specs/organizations.md).
"""

from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import SecretBox, hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import (
    ConflictError,
    InvalidTokenError,
    NotFoundError,
    RateLimitedError,
)
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.mail.outbox import queue_email
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.kernel.ratelimit import RateLimiter, Window
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record
from aiplc_core.modules.identity import User, normalize_email, user_id_by_email
from aiplc_core.modules.organizations.audit import AuditType
from aiplc_core.modules.organizations.authz import Action, membership_for, require, require_active
from aiplc_core.modules.organizations.emails import EmailTemplate
from aiplc_core.modules.organizations.models import Invitation, Membership, Organization, Role
from aiplc_core.modules.organizations.services.organizations import require_verified

INVITATION_LIFETIME = timedelta(days=7)
INVITE_ACTOR = Window(limit=30, seconds=3600)
TOKEN_IP = Window(limit=30, seconds=600)
INVITATION_NOT_FOUND = "Invitation not found."
PERSONAL = "Personal organisations cannot have other members."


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
        await require_active(db, organization_id)
        if organization.personal:
            raise ConflictError(PERSONAL)
        require_verified(actor)
        retry = await self._limiter.hit("invite_actor", str(actor.id), INVITE_ACTOR)
        if retry is not None:
            raise RateLimitedError(
                "Too many invitations. Try again later.", retry_after_seconds=retry
            )
        email_key = normalize_email(email)
        existing_user_id = await user_id_by_email(db, email)
        already = (
            None
            if existing_user_id is None
            else await db.scalar(
                select(Membership.id)
                .where(Membership.organization_id == organization_id)
                .where(Membership.user_id == existing_user_id)
            )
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
            template=EmailTemplate.INVITATION,
            to=invitation.email,
            send_key=f"{EmailTemplate.INVITATION.value}:{invitation.id}",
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
        require_verified(user)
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
        await require_active(db, organization.id)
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
