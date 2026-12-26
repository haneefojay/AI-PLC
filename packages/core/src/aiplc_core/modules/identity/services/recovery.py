"""Email and password proof for a lost second factor (auth.v1 §13)."""

import asyncio
from datetime import timedelta

from sqlalchemy import delete, select

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import (
    ConflictError,
    InvalidCredentialsError,
    InvalidTokenError,
    RateLimitedError,
)
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.mail.outbox import queue_email
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record

from ..audit import AuditType
from ..emails import EmailTemplate
from ..models import MfaReset, TokenPurpose, User
from ..module import IdentityModule
from . import tokens

DAY = timedelta(days=1)


def notify(
    uow: UnitOfWork, kernel: Kernel, email: str, title: str, message: str, link: str = ""
) -> None:
    queue_email(
        uow,
        kernel.box,
        template=EmailTemplate.ACCOUNT_NOTICE,
        to=email,
        context={"title": title, "message": message, "link": link},
    )


async def start(uow: UnitOfWork, kernel: Kernel, user: User, identity: IdentityModule) -> None:
    db = uow.session
    if (
        user.suspended_at
        or not user.email_verified_at
        or not await identity.mfa.is_enabled(db, user.id)
    ):
        raise ConflictError("Recovery requires an active, verified account with MFA.")
    existing = await db.get(MfaReset, user.id, with_for_update=True)
    if existing and (existing.complete_at or existing.expires_at > utcnow()):
        raise ConflictError("Recovery is already pending.")
    token = new_token()
    await db.merge(
        MfaReset(user_id=user.id, token_hash=hash_token(token), expires_at=utcnow() + DAY)
    )
    notify(
        uow,
        kernel,
        user.email,
        "Confirm two-step recovery",
        "Enter your password within 24 hours. If this was not you, contact support.",
        f"{kernel.settings.web_base_url.rstrip('/')}/mfa-reset#token={token}",
    )


async def cancel(uow: UnitOfWork, kernel: Kernel, user: User, *, required: bool = True) -> None:
    removed = await uow.session.scalar(
        delete(MfaReset).where(MfaReset.user_id == user.id).returning(MfaReset.user_id)
    )
    if not removed:
        if required:
            raise ConflictError("No recovery is pending.")
        return
    notify(
        uow, kernel, user.email, "Recovery cancelled", "The scheduled recovery has been cancelled."
    )


async def respond(
    uow: UnitOfWork,
    kernel: Kernel,
    identity: IdentityModule,
    meta: RequestMeta,
    token: str,
    password: str | None,
) -> None:
    db = uow.session
    retry = await kernel.limiter.hit("mfa_reset_ip", meta.ip_address or "unknown", Window(30, 600))
    if retry:
        raise RateLimitedError(retry_after_seconds=retry)
    row = await db.scalar(
        select(MfaReset).where(MfaReset.token_hash == hash_token(token)).with_for_update()
    )
    if not row or row.expires_at <= utcnow() or (row.complete_at is None) != (password is not None):
        raise InvalidTokenError()
    user = await db.get(User, row.user_id)
    if not user or await identity.role_for(db, user.id):
        raise InvalidTokenError()
    if password is None:
        await cancel(uow, kernel, user)
        event = AuditType.RESET_CANCELLED
    else:
        retry = await kernel.limiter.hit("mfa_reset_account", str(user.id), Window(5, 600))
        if retry:
            raise RateLimitedError(retry_after_seconds=retry)
        if user.suspended_at or not await identity.accounts.password_matches(user, password):
            raise InvalidCredentialsError()
        # Replace the proof token. It can never be reused for cancellation.
        key = new_token()
        row.token_hash = hash_token(key)
        row.complete_at = row.expires_at = utcnow() + DAY
        notify(
            uow,
            kernel,
            user.email,
            "Cancel two-step recovery",
            "Two-step verification will be removed in 24 hours. Cancel if unexpected.",
            f"{kernel.settings.web_base_url.rstrip('/')}/mfa-reset/cancel#token={key}",
        )
        event = AuditType.RESET_CONFIRMED
    record(db, event, meta, actor_user_id=user.id)
    await uow.commit()


async def complete_mfa_reset(kernel: Kernel, identity: IdentityModule) -> None:
    """Claim due requests from durable storage. Concurrent workers skip locked rows."""
    async with kernel.session_factory() as db:
        uow = UnitOfWork(db, kernel.jobs)
        now = utcnow()
        await db.execute(
            delete(MfaReset).where(MfaReset.complete_at.is_(None), MfaReset.expires_at <= now)
        )
        rows = await db.execute(
            select(MfaReset, User)
            .join(User, MfaReset.user_id == User.id)
            .where(MfaReset.complete_at <= now)
            .with_for_update(skip_locked=True)
            .limit(100)
        )
        for row, user in rows:
            if user.suspended_at or await identity.role_for(db, row.user_id):
                await db.delete(row)
                continue
            await identity.mfa.disable(db, user.id)
            await identity.sessions.revoke_all(db, user.id)
            await tokens.revoke_all(db, user.id, TokenPurpose.MFA_CHALLENGE)
            await db.delete(row)
            record(db, AuditType.RESET_COMPLETED, RequestMeta(), subject_user_id=user.id)
            notify(
                uow,
                kernel,
                user.email,
                "Two-step recovery complete",
                "Two-step verification was removed. All sessions ended. Set it up again.",
            )
        await uow.commit()


async def monitor_recovery(kernel: Kernel, identity: IdentityModule) -> None:
    from aiplc_core.kernel.logging import get_logger

    while True:
        try:
            await complete_mfa_reset(kernel, identity)
        except Exception as exc:
            get_logger("identity.recovery").error("recovery.failed", error=type(exc).__name__)
        await asyncio.sleep(60)
