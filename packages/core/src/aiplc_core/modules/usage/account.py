from uuid import UUID

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Charge, UsageCounter, UsageLimit


async def anonymize(db: AsyncSession, uid: UUID, org: UUID) -> None:
    await db.execute(delete(UsageLimit).where(UsageLimit.subject_id.in_([uid, org])))
    await db.execute(delete(UsageCounter).where(UsageCounter.subject_id.in_([uid, org])))
    anonymous = UUID(int=0)
    await db.execute(update(Charge).where(Charge.user_id == uid).values(user_id=anonymous))
    await db.execute(
        update(Charge)
        .where(Charge.organization_id == org)
        .values(organization_id=anonymous, run_id=None, conversation_id=None)
    )
