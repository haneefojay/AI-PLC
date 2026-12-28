"""Customer account operations available to staff. The caller commits once."""

from contextlib import suppress
from datetime import datetime, timedelta
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, ForbiddenError, NotFoundError
from aiplc_core.kernel.pagination import Page, decode_cursor, page_of
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import StaffActor, StaffEvent

from .models import (
    BetaInvitation,
    MfaReset,
    MfaTotp,
    RegistrationMode,
    TokenPurpose,
    User,
    UserSession,
)
from .module import IdentityModule
from .services import recovery, tokens
from .services.accounts import normalize_email
from .services.recovery import notify as notify


class Customer(BaseModel):
    id: UUID
    email: str
    display_name: str
    created_at: datetime
    email_verified_at: datetime | None
    suspended_at: datetime | None
    suspension_reason: str | None


_CUSTOMER_FIELDS = load_only(
    User.id,
    User.email,
    User.display_name,
    User.created_at,
    User.email_verified_at,
    User.suspended_at,
    User.suspension_reason,
    User.deletion_due,
    raiseload=True,
)


class StaffSessionInfo(BaseModel):
    ip_address: str | None
    user_agent: str | None
    last_seen_at: datetime


class Profile(Customer):
    mfa_enabled: bool
    deletion_pending: bool
    recovery_pending: bool
    last_activity: datetime | None
    sessions: list[StaffSessionInfo]
    session_count: int


class BetaItem(BaseModel):
    id: UUID
    email: str
    created_at: datetime
    expires_at: datetime
    used_at: datetime | None
    revoked_at: datetime | None


class UserCounts(BaseModel):
    total: int
    verified: int
    active_7d: int
    active_30d: int
    suspended: int


async def counts(db: AsyncSession, actor: StaffActor) -> UserCounts:
    actor.check()

    async def active(days: int) -> int:
        return (
            await db.scalar(
                select(func.count(func.distinct(UserSession.user_id))).where(
                    UserSession.last_seen_at >= utcnow() - timedelta(days=days)
                )
            )
            or 0
        )

    total, verified, suspended = (
        await db.execute(
            select(
                func.count(User.id),
                func.count(User.email_verified_at),
                func.count(User.suspended_at),
            )
        )
    ).one()
    return UserCounts(
        total=total,
        verified=verified,
        suspended=suspended,
        active_7d=await active(7),
        active_30d=await active(30),
    )


async def listing(
    db: AsyncSession,
    actor: StaffActor,
    q: str | None,
    status: str | None,
    limit: int,
    cursor: str | None,
) -> Page[Customer]:
    actor.check()
    stmt = select(User).options(_CUSTOMER_FIELDS)
    if q or status:
        actor.log(db, StaffEvent.VIEW, search=q or "", target=f"users {status or ''}")
    if q:
        condition = User.email_normalized.startswith(normalize_email(q), autoescape=True)
        with suppress(ValueError):
            condition = User.id == UUID(q)
        stmt = stmt.where(condition)
    if status == "suspended":
        stmt = stmt.where(User.suspended_at.is_not(None))
    if status == "active":
        stmt = stmt.where(User.suspended_at.is_(None))
    if status == "unverified":
        stmt = stmt.where(User.email_verified_at.is_(None))
    if after := decode_cursor(cursor):
        stmt = stmt.where(User.id < after)
    rows = await db.scalars(stmt.order_by(User.id.desc()).limit(limit + 1))
    return page_of(
        [Customer.model_validate(r, from_attributes=True) for r in rows], limit, lambda x: x.id
    )


async def profile(
    db: AsyncSession, actor: StaffActor, identity: IdentityModule, uid: UUID
) -> Profile:
    actor.check()
    user = await db.get(User, uid, options=[_CUSTOMER_FIELDS])
    if not user:
        raise NotFoundError()
    actor.log(db, StaffEvent.VIEW, user=uid)
    active = await identity.sessions.list_active(db, uid)
    now = utcnow()
    count = await db.scalar(
        select(func.count(UserSession.id)).where(
            UserSession.user_id == uid,
            UserSession.revoked_at.is_(None),
            UserSession.idle_expires_at > now,
            UserSession.absolute_expires_at > now,
        )
    )
    return Profile(
        **Customer.model_validate(user, from_attributes=True).model_dump(),
        mfa_enabled=await identity.mfa.is_enabled(db, uid),
        deletion_pending=user.deletion_due is not None,
        recovery_pending=await db.get(MfaReset, uid) is not None,
        last_activity=await db.scalar(
            select(func.max(UserSession.last_seen_at)).where(UserSession.user_id == uid)
        ),
        sessions=[StaffSessionInfo.model_validate(r, from_attributes=True) for r in active],
        session_count=count or 0,
    )


async def target(db: AsyncSession, actor: StaffActor, identity: IdentityModule, uid: UUID) -> User:
    actor.check()
    user = await db.get(User, uid, with_for_update=True, populate_existing=True)
    if not user:
        raise NotFoundError()
    if not actor.os_user and await identity.role_for(db, uid):
        raise ForbiddenError("Staff accounts cannot be changed here.")
    return user


async def eligible(db: AsyncSession, actor: StaffActor, uid: UUID) -> None:
    actor.check(StaffEvent.GRANT)
    user = await db.get(User, uid, with_for_update=True)
    factor = await db.get(MfaTotp, uid, with_for_update=True)
    if (
        not user
        or user.suspended_at
        or user.deletion_due
        or not user.email_verified_at
        or not factor
        or not factor.confirmed_at
    ):
        raise ConflictError("Grant requires verified email and enabled TOTP on an active account.")
    if await db.get(MfaReset, uid):
        raise ConflictError("Cancel recovery before granting a role.")


async def act(
    uow: UnitOfWork,
    kernel: Kernel,
    actor: StaffActor,
    identity: IdentityModule,
    uid: UUID,
    event: StaffEvent,
) -> None:
    actor.check(event)
    db = uow.session
    user = await target(db, actor, identity, uid)
    if event == StaffEvent.DELETE_ACCOUNT:
        await identity.data.schedule(uow, kernel, user, identity)
    elif user.deletion_due and event in (StaffEvent.START, StaffEvent.PASSWORD, StaffEvent.VERIFY):
        raise ConflictError("Deletion is pending.")
    elif event in (StaffEvent.SUSPEND, StaffEvent.RESTORE):
        pause = event == StaffEvent.SUSPEND
        if bool(user.suspended_at) == pause:
            raise ConflictError()
        user.suspended_at = utcnow() if pause else None
        user.suspension_reason = actor.reason if pause else None
        if pause:
            await tokens.revoke_all(db, uid, TokenPurpose.PASSWORD_RESET)
            await recovery.cancel(uow, kernel, user, required=False)
            notify(
                uow,
                kernel,
                user.email,
                "Account suspended",
                "Your account has been suspended and all sessions ended. Contact support.",
            )
        else:
            notify(uow, kernel, user.email, "Account reactivated", "You can sign in again.")
    elif event == StaffEvent.LOGOUT:
        notify(uow, kernel, user.email, "Sessions ended", "All your sessions have been signed out.")
    elif event == StaffEvent.VERIFY:
        if user.email_verified_at:
            raise ConflictError("Already verified.")
        await identity.accounts.send_verification(uow, user)
    elif event == StaffEvent.PASSWORD:
        if user.suspended_at:
            raise ConflictError("Account suspended.")
        await identity.accounts.send_reset(uow, user)
    elif event == StaffEvent.START:
        await recovery.start(uow, kernel, user, identity)
    elif event == StaffEvent.CANCEL:
        await recovery.cancel(uow, kernel, user)
    else:
        raise ForbiddenError()
    if event in (StaffEvent.LOGOUT, StaffEvent.SUSPEND):
        await tokens.revoke_all(db, uid, TokenPurpose.MFA_CHALLENGE)
        await identity.sessions.revoke_all(db, uid)
    actor.log(db, event, user=uid)


async def revoke_everyone(
    uow: UnitOfWork, kernel: Kernel, actor: StaffActor, keep: UUID | None
) -> None:
    actor.check(StaffEvent.ALL)
    db = uow.session
    stmt = update(UserSession).where(UserSession.revoked_at.is_(None))
    if keep:
        stmt = stmt.where(UserSession.id != keep)
    ids = set(await db.scalars(stmt.values(revoked_at=utcnow()).returning(UserSession.user_id)))
    if ids:
        for email in await db.scalars(select(User.email).where(User.id.in_(ids))):
            notify(
                uow,
                kernel,
                email,
                "Sessions ended",
                "The platform team signed out sessions across Zoralogic.",
            )
    actor.log(db, StaffEvent.ALL, target=str(len(ids)))


async def mode(db: AsyncSession, actor: StaffActor) -> str:
    actor.check(admin=True)
    row = await db.get(RegistrationMode, 1)
    return row.mode if row else "open"


async def set_mode(db: AsyncSession, actor: StaffActor, value: str) -> None:
    actor.check(StaffEvent.MODE)
    stmt = insert(RegistrationMode).values(id=1, mode=value)
    await db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_={"mode": value}))
    actor.log(db, StaffEvent.MODE, target=value)


async def invite(uow: UnitOfWork, kernel: Kernel, actor: StaffActor, email: str) -> None:
    actor.check(StaffEvent.INVITE)
    db = uow.session
    address = normalize_email(email)
    if await db.scalar(select(User.id).where(User.email_normalized == address)):
        raise ConflictError("This address is already registered.")
    token = new_token()
    await db.execute(
        update(BetaInvitation)
        .where(
            BetaInvitation.email == address,
            BetaInvitation.used_at.is_(None),
            BetaInvitation.revoked_at.is_(None),
        )
        .values(revoked_at=utcnow())
    )
    row = BetaInvitation(
        email=address, token_hash=hash_token(token), expires_at=utcnow() + timedelta(days=7)
    )
    db.add(row)
    await db.flush()
    notify(
        uow,
        kernel,
        email,
        "Join the beta",
        "Create an account with this address within seven days.",
        f"{kernel.settings.web_base_url.rstrip('/')}/sign-up#token={token}",
    )
    actor.log(db, StaffEvent.INVITE, target=str(row.id))


async def withdraw(db: AsyncSession, actor: StaffActor, key: UUID) -> None:
    actor.check(StaffEvent.WITHDRAW)
    row = await db.get(BetaInvitation, key, with_for_update=True)
    if not row:
        raise NotFoundError()
    if row.used_at or row.revoked_at:
        raise ConflictError()
    row.revoked_at = utcnow()
    actor.log(db, StaffEvent.WITHDRAW, target=str(key))


async def invitations(
    db: AsyncSession, actor: StaffActor, limit: int, cursor: str | None
) -> Page[BetaItem]:
    actor.check(admin=True)
    stmt = select(BetaInvitation)
    if after := decode_cursor(cursor):
        stmt = stmt.where(BetaInvitation.id < after)
    rows = await db.scalars(stmt.order_by(BetaInvitation.id.desc()).limit(limit + 1))
    return page_of(
        [BetaItem.model_validate(r, from_attributes=True) for r in rows], limit, lambda x: x.id
    )
