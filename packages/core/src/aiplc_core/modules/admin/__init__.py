"""Platform administration (ADR-0018)."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.modules.admin.models import PlatformStaff


async def role_for(db: AsyncSession, user_id: UUID) -> str | None:
    return await db.scalar(select(PlatformStaff.role).where(PlatformStaff.user_id == user_id))
