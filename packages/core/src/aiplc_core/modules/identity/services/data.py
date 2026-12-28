"""Personal data operations. Owning modules contribute via injected hooks."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import TYPE_CHECKING
from uuid import UUID
from zipfile import ZipFile

from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, InvalidTokenError, RateLimitedError
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.idempotency import IdempotencyRecord
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.mail.models import EmailDelivery
from aiplc_core.kernel.mail.outbox import queue_email
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record

from ..audit import AuditType
from ..emails import EmailTemplate
from ..models import AuthToken, BetaInvitation, MfaReset, TermsAcceptance, User

if TYPE_CHECKING:
    from ..module import IdentityModule

TERMS = "2026-12-27"
PRIVACY = "2026-12-27"
# Set only after both release texts have been reviewed and newly versioned.
APPROVED_VERSIONS: tuple[str, str] | None = None


def require_release_policies() -> None:
    current = (TERMS, PRIVACY)
    if "2026-12-27" in current or current != APPROVED_VERSIONS:
        raise RuntimeError("Production requires approved terms and privacy versions.")


class PolicyVersions(BaseModel):
    terms_version: str
    privacy_version: str


class PolicyStatus(PolicyVersions):
    accepted_at: datetime | None


async def policy_status(db: AsyncSession, uid: UUID) -> PolicyStatus:
    row = await db.get(TermsAcceptance, (uid, TERMS, PRIVACY))
    return PolicyStatus(
        terms_version=TERMS, privacy_version=PRIVACY, accepted_at=row.accepted_at if row else None
    )


async def accept(db: AsyncSession, uid: UUID, body: PolicyVersions, meta: RequestMeta) -> None:
    if (body.terms_version, body.privacy_version) != (TERMS, PRIVACY):
        raise ConflictError("Review the current terms and privacy notice.")
    added = await db.scalar(
        insert(TermsAcceptance)
        .values(user_id=uid, **body.model_dump())
        .on_conflict_do_nothing()
        .returning(TermsAcceptance.user_id)
    )
    if added:
        record(db, AuditType.ACCEPTED, meta, actor_user_id=uid, details=body.model_dump())
    await db.commit()


async def pending_ids(db: AsyncSession, ids: list[UUID]) -> set[UUID]:
    return set(
        await db.scalars(select(User.id).where(User.id.in_(ids), User.deletion_due.is_not(None)))
    )


class AccountDataService:
    def __init__(
        self,
        *,
        scope: Callable[[AsyncSession, UUID, bool, ZipFile | None], Awaitable[UUID]],
        check_site: Callable[[AsyncSession, UUID], Awaitable[None]],
        check_runs: Callable[[AsyncSession, UUID, UUID], Awaitable[None]],
        cleanup: Callable[[AsyncSession, UUID, str], Awaitable[None]],
        anonymize: Callable[[AsyncSession, UUID, UUID], Awaitable[None]],
        projects: Callable[[AsyncSession, UUID, ZipFile], Awaitable[list[UUID]]],
        runs: Callable[[AsyncSession, UUID, ZipFile], Awaitable[list[UUID]]],
        agent: Callable[[AsyncSession, list[UUID], list[UUID], ZipFile], Awaitable[None]],
        plants: Callable[[AsyncSession, list[UUID], ZipFile], Awaitable[None]],
    ) -> None:
        self.scope = scope
        self.check_site = check_site
        self.check_runs = check_runs
        self.cleanup = cleanup
        self.anonymize = anonymize
        self.projects = projects
        self.runs = runs
        self.agent = agent
        self.plants = plants

    async def export(self, db: AsyncSession, user: User, z: ZipFile, meta: RequestMeta) -> None:
        from aiplc_core.kernel.archive import write_rows

        uid = user.id
        await write_rows(
            db,
            z,
            "account",
            select(
                User.id, User.email, User.display_name, User.created_at, User.email_verified_at
            ).where(User.id == uid),
        )
        await write_rows(
            db,
            z,
            "acceptances",
            select(
                TermsAcceptance.terms_version,
                TermsAcceptance.privacy_version,
                TermsAcceptance.accepted_at,
            ).where(TermsAcceptance.user_id == uid),
        )
        org = await self.scope(db, uid, False, z)
        projects = await self.projects(db, org, z)
        runs = await self.runs(db, org, z)
        await self.agent(db, projects, runs, z)
        await self.plants(db, projects, z)
        record(db, AuditType.EXPORTED, meta, actor_user_id=uid)
        await db.commit()

    async def schedule(
        self, uow: UnitOfWork, kernel: Kernel, user: User, identity: IdentityModule
    ) -> None:

        db = uow.session
        await db.refresh(user, with_for_update=True)
        if user.deletion_due or await identity.role_for(db, user.id):
            raise ConflictError("This account cannot be scheduled for deletion.")
        org = await self.scope(db, user.id, True, None)
        await self.check_site(db, org)
        token = new_token()
        digest = hash_token(token)
        user.cancellation_hash = digest
        user.deletion_due = utcnow() + timedelta(days=7)
        await identity.sessions.revoke_all(db, user.id)
        await db.execute(delete(AuthToken).where(AuthToken.user_id == user.id))
        await db.execute(delete(MfaReset).where(MfaReset.user_id == user.id))
        queue_email(
            uow,
            kernel.box,
            template=EmailTemplate.ACCOUNT_NOTICE,
            to=user.email,
            user_id=user.id,
            send_key="deletion:" + digest.hex(),
            context={
                "title": "Cancel account deletion",
                "message": f"Deletion is scheduled for {user.deletion_due:%Y-%m-%d %H:%M UTC}. "
                "You have seven days to cancel.",
                "link": f"{kernel.settings.web_base_url.rstrip('/')}/deletion/cancel#token={token}",
            },
        )

    async def purge(self, db: AsyncSession, identity: IdentityModule, uid: UUID) -> None:
        user = await db.scalar(
            select(User)
            .where(User.id == uid, User.deletion_due <= utcnow())
            .with_for_update(skip_locked=True)
        )
        if not user:
            return
        # Never purge if dispatch failed after the request committed.
        if user.cancellation_hash is None or not await db.scalar(
            select(EmailDelivery.id).where(
                EmailDelivery.send_key == "deletion:" + user.cancellation_hash.hex(),
                EmailDelivery.user_id == uid,
            )
        ):
            user.deletion_due = None
            user.cancellation_hash = None
            record(
                db,
                AuditType.CANCELLED,
                RequestMeta(),
                subject_user_id=uid,
                details={"reason": "notice_not_sent"},
            )
            await db.commit()
            return
        if await identity.role_for(db, uid):
            raise ConflictError("Remove staff access first.")
        org = await self.scope(db, uid, True, None)
        await self.check_site(db, org)
        await self.check_runs(db, uid, org)
        await self.anonymize(db, uid, org)
        await self.cleanup(db, org, user.email_normalized)
        await db.execute(
            delete(BetaInvitation).where(BetaInvitation.email == user.email_normalized)
        )
        await db.execute(delete(IdempotencyRecord).where(IdempotencyRecord.user_id == uid))
        await db.execute(delete(EmailDelivery).where(EmailDelivery.user_id == uid))
        await db.delete(user)
        record(db, AuditType.DELETED, RequestMeta(), subject_user_id=uid)
        await db.commit()


async def cancel_deletion(db: AsyncSession, kernel: Kernel, token: str, meta: RequestMeta) -> None:
    retry = await kernel.limiter.hit(
        "cancel_deletion", meta.ip_address or "unknown", Window(30, 600)
    )
    if retry:
        raise RateLimitedError(retry_after_seconds=retry)
    user = await db.scalar(
        select(User)
        .where(User.cancellation_hash == hash_token(token), User.deletion_due > utcnow())
        .with_for_update()
    )
    if not user:
        raise InvalidTokenError()
    user.deletion_due = None
    user.cancellation_hash = None
    record(db, AuditType.CANCELLED, meta, subject_user_id=user.id)
    await db.commit()


async def monitor_deletions(kernel: Kernel, identity: IdentityModule) -> None:
    log = get_logger("identity.deletion")
    while True:
        try:
            async with kernel.session_factory() as db:
                ids = list(await db.scalars(select(User.id).where(User.deletion_due <= utcnow())))
            for uid in ids:
                try:
                    async with kernel.session_factory() as db:
                        await identity.data.purge(db, identity, uid)
                except Exception as exc:
                    log.warning("deletion.deferred", error=type(exc).__name__)
        except Exception as exc:
            log.error("deletion.monitor.failed", error=type(exc).__name__)
        await asyncio.sleep(60)
