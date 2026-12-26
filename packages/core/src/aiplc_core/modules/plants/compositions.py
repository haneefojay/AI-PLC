"""Project plant versions and optimistic concurrency."""

import uuid
from enum import StrEnum
from typing import Any

from sqlalchemy import ForeignKey, UniqueConstraint, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin
from aiplc_core.kernel.errors import ConflictError, NotFoundError
from aiplc_simulator.composer import CompositionValidator
from aiplc_simulator.loader import Plant


class PlantEvent(StrEnum):
    PROPOSE = "plant.proposed"
    EDIT = "plant.edited"
    CONFIRM = "plant.confirmed"


class ProjectPlant(IdMixin, Base):
    __tablename__ = "project_plants"
    __table_args__ = (UniqueConstraint("project_id", "revision"),)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    spec_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("io_specs.id", ondelete="CASCADE")
    )
    revision: Mapped[int]
    status: Mapped[str]
    document: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))

    @property
    def plant_id(self) -> str:
        return "composed-" + self.id.hex

    @classmethod
    async def latest(
        cls,
        db: AsyncSession,
        project: uuid.UUID,
        revision: int | None = None,
        *,
        lock: bool = False,
    ) -> "ProjectPlant|None":
        if revision is not None or lock:
            await db.execute(
                select(
                    func.pg_advisory_xact_lock(func.hashtextextended(f"composition:{project}", 0))
                )
            )
        row = await db.scalar(
            select(cls)
            .where(cls.project_id == project)
            .order_by(cls.revision.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
        if revision is not None and (row.revision if row else 0) != revision:
            raise ConflictError("Reload the current plant.")
        return row

    @classmethod
    async def confirmed(
        cls, db: AsyncSession, project: uuid.UUID, spec: uuid.UUID, plant_id: str
    ) -> Plant:
        try:
            key = uuid.UUID(plant_id.removeprefix("composed-"))
        except ValueError:
            raise NotFoundError() from None
        row = await db.get(cls, key)
        if (
            not row
            or row.project_id != project
            or row.spec_version_id != spec
            or row.status != "confirmed"
            or row.plant_id != plant_id
            or not row.document
        ):
            raise NotFoundError()
        return CompositionValidator.validate(row.document)
