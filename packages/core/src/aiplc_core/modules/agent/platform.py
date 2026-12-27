from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.modules.audit import StaffActor

from .models import Round


async def rounds(db: AsyncSession, actor: StaffActor, run: UUID) -> int:
    actor.check()
    return await db.scalar(select(func.count(Round.id)).where(Round.run_id == run)) or 0
