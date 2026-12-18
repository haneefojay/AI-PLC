"""Projects in an organisation (docs/specs/projects.md). Every query is scoped by organisation."""

from __future__ import annotations

import uuid
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, NotFoundError
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.modules.projects.models import Project

NOT_FOUND = "Project not found."


class ProjectStatus(StrEnum):
    ACTIVE = "active"
    ARCHIVED = "archived"


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def clean_description(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


class ProjectService:
    async def list(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        *,
        status: ProjectStatus,
        query: str | None,
        limit: int,
        cursor: str | None,
    ) -> Page[Project]:
        stmt = select(Project).where(Project.organization_id == organization_id)
        if status is ProjectStatus.ACTIVE:
            stmt = stmt.where(Project.archived_at.is_(None))
        else:
            stmt = stmt.where(Project.archived_at.is_not(None))
        if query:
            stmt = stmt.where(Project.name.ilike(f"%{_escape_like(query)}%", escape="\\"))
        after = decode_cursor(cursor)
        if after is not None:
            stmt = stmt.where(Project.id < after)
        rows = list(await db.scalars(stmt.order_by(Project.id.desc()).limit(limit + 1)))
        has_more = len(rows) > limit
        items = rows[:limit]
        return Page(items, encode_cursor(items[-1].id) if has_more and items else None)

    async def get(
        self, db: AsyncSession, organization_id: uuid.UUID, project_id: uuid.UUID
    ) -> Project:
        project = await db.scalar(
            select(Project)
            .where(Project.id == project_id)
            .where(Project.organization_id == organization_id)
        )
        if project is None:
            raise NotFoundError(NOT_FOUND)
        return project

    async def create(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        *,
        name: str,
        description: str | None,
        created_by: uuid.UUID,
    ) -> Project:
        project = Project(
            organization_id=organization_id,
            name=name.strip(),
            description=clean_description(description),
            created_by_user_id=created_by,
        )
        db.add(project)
        await db.commit()
        return project

    async def update(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        name: str | None,
        description: str | None,
        description_set: bool,
    ) -> Project:
        project = await self.get(db, organization_id, project_id)
        if project.archived_at is not None:
            raise ConflictError("Archived projects cannot be edited. Restore it first.")
        if name is not None:
            project.name = name.strip()
        if description_set:
            project.description = clean_description(description)
        await db.commit()
        await db.refresh(project)
        return project

    async def archive(
        self, db: AsyncSession, organization_id: uuid.UUID, project_id: uuid.UUID
    ) -> Project:
        project = await self.get(db, organization_id, project_id)
        if project.archived_at is None:
            project.archived_at = utcnow()
            await db.commit()
            await db.refresh(project)
        return project

    async def restore(
        self, db: AsyncSession, organization_id: uuid.UUID, project_id: uuid.UUID
    ) -> Project:
        project = await self.get(db, organization_id, project_id)
        if project.archived_at is not None:
            project.archived_at = None
            await db.commit()
            await db.refresh(project)
        return project
