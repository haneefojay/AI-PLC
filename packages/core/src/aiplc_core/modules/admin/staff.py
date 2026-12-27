"""Platform administration (ADR-0018)."""

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import (
    ConflictError,
    ForbiddenError,
    MfaRequiredError,
    MfaSetupRequiredError,
    NotFoundError,
    RateLimitedError,
    TotpRequiredError,
)
from aiplc_core.kernel.http.deps import KernelDep, MetaDep, UowDep
from aiplc_core.kernel.http.request import RequestMeta, came_from
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import StaffActor, StaffEvent
from aiplc_core.modules.identity import (
    AuthDep,
    IdentityDep,
    IdentityModule,
    PlatformRole,
    users_by_ids,
)
from aiplc_core.modules.identity import platform as accounts

from .models import PlatformStaff


class StaffInfo(BaseModel):
    user_id: UUID
    email: str
    role: PlatformRole
    granted_at: datetime


@dataclass(frozen=True)
class Access:
    uow: UnitOfWork
    kernel: Kernel
    identity: IdentityModule
    actor: StaffActor
    session_id: UUID | None = None

    @property
    def db(self) -> AsyncSession:
        return self.uow.session

    def write(self, reason: str) -> StaffActor:
        return replace(self.actor, reason=reason.strip())


async def access(
    request: Request,
    auth: AuthDep,
    identity: IdentityDep,
    kernel: KernelDep,
    uow: UowDep,
    meta: MetaDep,
) -> Access:
    uid = auth.user.id
    db = uow.session
    role = await role_for(db, uid)
    if not role:
        raise NotFoundError()
    retry = await kernel.limiter.hit("platform", str(uid), Window(120, 60))
    if retry:
        raise RateLimitedError(retry_after_seconds=retry)
    if not await identity.mfa.is_enabled(db, uid):
        raise MfaSetupRequiredError()
    now = utcnow()
    proof = auth.session.mfa_verified_at
    if proof is None or proof <= now - timedelta(minutes=30):
        raise MfaRequiredError()
    actor = StaffActor(uid, role, meta)
    actor.check()
    networks = kernel.settings.admin_allowed_networks
    if networks and not came_from(request, networks):
        raise ForbiddenError()
    if request.method != "GET" and (
        auth.session.mfa_method != "totp" or proof <= now - timedelta(minutes=10)
    ):
        raise TotpRequiredError()
    return Access(uow, kernel, identity, actor, auth.session.id)


AdminAccessDep = Annotated[Access, Depends(access)]


async def list_staff(ctx: Access) -> list[StaffInfo]:
    ctx.actor.check()
    rows = list(await ctx.db.scalars(select(PlatformStaff).order_by(PlatformStaff.granted_at)))
    users = await users_by_ids(ctx.db, [row.user_id for row in rows])
    return [
        StaffInfo(
            user_id=r.user_id,
            email=users[r.user_id].email,
            role=PlatformRole(r.role),
            granted_at=r.granted_at,
        )
        for r in rows
    ]


async def change_role(ctx: Access, uid: UUID, role: str | None) -> None:
    actor = ctx.actor
    event = StaffEvent.GRANT if role else StaffEvent.REVOKE
    actor.check(event)
    if not actor.os_user:
        raise ForbiddenError()
    if role:
        await accounts.eligible(ctx.db, actor, uid)
    row = await ctx.db.get(PlatformStaff, uid, with_for_update=True)
    if role:
        if row:
            raise ConflictError("Revoke the existing role first.")
        ctx.db.add(PlatformStaff(user_id=uid, role=role, granted_by=actor.os_user))
    else:
        if not row:
            raise NotFoundError()
        await ctx.db.delete(row)
    actor.log(ctx.db, event, user=uid, target=role or "revoked")
    await ctx.db.flush()
    for staff in await list_staff(ctx):
        if staff.role == "administrator":
            accounts.notify(
                ctx.uow,
                ctx.kernel,
                staff.email,
                "Platform staff changed",
                f"{actor.os_user} changed the platform role for {uid} to {role or 'none'}.",
            )


async def role_for(db: AsyncSession, user_id: UUID) -> PlatformRole | None:
    value = await db.scalar(select(PlatformStaff.role).where(PlatformStaff.user_id == user_id))
    return PlatformRole(value) if value else None


async def seed_staff(
    uow: UnitOfWork, kernel: Kernel, identity: IdentityModule, uid: UUID, role: str
) -> None:
    """Only for fresh accounts created by the development seed command."""
    if kernel.settings.env.value != "development":
        raise ForbiddenError()
    from .cli import os_user

    actor = StaffActor(None, "administrator", RequestMeta(), "Development seed", os_user())
    await change_role(Access(uow, kernel, identity, actor), uid, role)
