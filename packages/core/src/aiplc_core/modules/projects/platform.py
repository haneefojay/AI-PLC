from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.modules.audit import StaffActor

from .models import Project


async def count(db: AsyncSession, actor: StaffActor, org: UUID | None = None) -> int:
    actor.check()
    stmt = select(func.count(Project.id))
    if org:
        stmt = stmt.where(Project.organization_id == org)
    return await db.scalar(stmt) or 0
