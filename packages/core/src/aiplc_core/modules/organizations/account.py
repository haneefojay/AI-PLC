"""Resolve only the user's own personal workspace. Serialize owner changes."""

from uuid import UUID
from zipfile import ZipFile

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.archive import write_rows
from aiplc_core.kernel.errors import ConflictError

from .models import Invitation, Membership, Organization, Role
from .services.memberships import LAST_OWNER, available_owners


async def scope(db: AsyncSession, uid: UUID, lock: bool, z: ZipFile | None) -> UUID:
    mine = (
        select(Organization.id, Organization.name, Organization.personal, Membership.role)
        .join(Membership)
        .where(Membership.user_id == uid)
        .order_by(Organization.id)
    )
    if z:
        await write_rows(db, z, "memberships", mine)
    if lock:
        mine = mine.with_for_update(of=Organization)
    personal = None
    for oid, _, is_personal, role in (await db.execute(mine)).all():
        if is_personal:
            others = (
                select(Membership.id)
                .where(Membership.organization_id == oid, Membership.user_id != uid)
                .limit(1)
            )
            if personal is not None or role != Role.OWNER or await db.scalar(others):
                raise ConflictError("Check personal workspace ownership.")
            personal = oid
        elif lock and role == Role.OWNER and not await available_owners(db, oid, uid):
            raise ConflictError(LAST_OWNER)
    if personal is None:
        raise ConflictError("Personal workspace missing.")
    return personal


async def cleanup(db: AsyncSession, org: UUID, email: str) -> None:
    await db.execute(delete(Invitation).where(Invitation.email_normalized == email))
    await db.execute(
        delete(Organization).where(Organization.id == org, Organization.personal.is_(True))
    )
