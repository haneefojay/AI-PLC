from uuid import UUID
from zipfile import ZipFile

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.archive import write_rows

from .compositions import ProjectPlant


async def export(db: AsyncSession, projects: list[UUID], z: ZipFile) -> None:
    await write_rows(
        db,
        z,
        "plants",
        select(
            ProjectPlant.project_id,
            ProjectPlant.spec_version_id,
            ProjectPlant.revision,
            ProjectPlant.status,
            ProjectPlant.document,
        ).where(ProjectPlant.project_id.in_(projects)),
    )
