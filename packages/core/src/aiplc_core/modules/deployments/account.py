from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError

from .models import FINAL, Deployment


async def check(db: AsyncSession, org: UUID) -> None:
    if await db.scalar(
        select(Deployment.id)
        .where(
            Deployment.organization_id == org,
            Deployment.status.not_in(FINAL) | Deployment.on_runtime,
        )
        .limit(1)
    ):
        raise ConflictError("Stop or withdraw personal deployments before deleting the account.")
