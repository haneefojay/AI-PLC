from datetime import datetime
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, NotFoundError
from aiplc_core.kernel.pagination import Page, decode_cursor, page_of
from aiplc_core.modules.audit import StaffActor, StaffEvent

from .models import Membership, Organization


class OrgItem(BaseModel):
    id: UUID
    name: str
    personal: bool
    created_at: datetime
    suspended_at: datetime | None
    suspension_reason: str | None


class StaffMembership(BaseModel):
    user_id: UUID
    organization_id: UUID
    name: str
    role: str


async def count(db: AsyncSession, actor: StaffActor) -> int:
    actor.check()
    return await db.scalar(select(func.count(Organization.id))) or 0


async def listing(
    db: AsyncSession, actor: StaffActor, q: str | None, limit: int, cursor: str | None
) -> Page[OrgItem]:
    actor.check()
    stmt = select(Organization)
    if q:
        actor.log(db, StaffEvent.VIEW, search=q, target="organizations")
        stmt = stmt.where(Organization.name.istartswith(q, autoescape=True))
    if after := decode_cursor(cursor):
        stmt = stmt.where(Organization.id < after)
    rows = await db.scalars(stmt.order_by(Organization.id.desc()).limit(limit + 1))
    return page_of(
        [OrgItem.model_validate(r, from_attributes=True) for r in rows], limit, lambda x: x.id
    )


async def get(db: AsyncSession, actor: StaffActor, org: UUID, *, view: bool = False) -> OrgItem:
    actor.check()
    row = await db.get(Organization, org)
    if not row:
        raise NotFoundError()
    if view:
        actor.log(db, StaffEvent.VIEW, org=org)
    return OrgItem.model_validate(row, from_attributes=True)


async def memberships(
    db: AsyncSession, actor: StaffActor, *, user: UUID | None = None, org: UUID | None = None
) -> list[StaffMembership]:
    actor.check()
    stmt = select(Membership, Organization.name).join(Organization)
    stmt = stmt.where(Membership.user_id == user if user else Membership.organization_id == org)
    return [
        StaffMembership(
            user_id=m.user_id, organization_id=m.organization_id, name=name, role=m.role
        )
        for m, name in await db.execute(stmt)
    ]


async def suspend(db: AsyncSession, actor: StaffActor, org: UUID, paused: bool) -> None:
    event = StaffEvent.FREEZE if paused else StaffEvent.UNFREEZE
    actor.check(event)
    row = await db.get(Organization, org, with_for_update=True)
    if not row:
        raise NotFoundError()
    if bool(row.suspended_at) == paused:
        raise ConflictError()
    row.suspended_at = utcnow() if paused else None
    row.suspension_reason = actor.reason if paused else None
    actor.log(db, event, org=org)
