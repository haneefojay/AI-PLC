from uuid import UUID
from zipfile import ZipFile

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.archive import write_rows

from .models import Project


async def export(db: AsyncSession, org: UUID, z: ZipFile) -> list[UUID]:
    own = Project.organization_id == org
    await write_rows(
        db,
        z,
        "projects",
        select(
            Project.id,
            Project.name,
            Project.description,
            Project.created_at,
            Project.updated_at,
            Project.archived_at,
        ).where(own),
    )
    return list(await db.scalars(select(Project.id).where(own)))
