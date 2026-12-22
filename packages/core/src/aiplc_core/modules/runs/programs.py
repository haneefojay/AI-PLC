"""Program versions (docs/specs/runs.md section 1): immutable snapshots of Structured Text."""

from __future__ import annotations

import hashlib
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError, NotFoundError, PayloadTooLargeError
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs.models import ProgramOrigin, ProgramVersion

NOT_FOUND = "Program not found."
MAX_SOURCE_BYTES = 64 * 1024
ARCHIVED = "This project is archived. Restore it to save programs or start runs."


def source_sha256(source: str) -> str:
    return hashlib.sha256(source.encode("utf-8")).hexdigest()


class ProgramService:
    def __init__(self, projects: ProjectService) -> None:
        self._projects = projects

    async def save(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        source: str,
        label: str | None,
        created_by: uuid.UUID,
        origin: ProgramOrigin = ProgramOrigin.MANUAL,
    ) -> tuple[ProgramVersion, bool]:
        """Save a new version; returns it and whether it was created (False: same as latest)."""
        size = len(source.encode("utf-8"))
        if size > MAX_SOURCE_BYTES:
            raise PayloadTooLargeError("The program is larger than 64 KiB.")
        project = await self._projects.get(db, organization_id, project_id)
        if project.archived_at is not None:
            raise ConflictError(ARCHIVED)
        # Serialise saves to one project so version numbers never collide.
        await db.execute(
            select(func.pg_advisory_xact_lock(func.hashtextextended(f"programs:{project_id}", 0)))
        )
        sha = source_sha256(source)
        latest = await db.scalar(
            select(ProgramVersion)
            .where(ProgramVersion.project_id == project_id)
            .order_by(ProgramVersion.version.desc())
            .limit(1)
        )
        if origin is ProgramOrigin.MANUAL and latest is not None and latest.sha256 == sha:
            return latest, False
        version = ProgramVersion(
            organization_id=organization_id,
            project_id=project_id,
            version=(latest.version + 1) if latest is not None else 1,
            label=label,
            origin=origin.value,
            sha256=sha,
            size_bytes=size,
            source=source,
            created_by_user_id=created_by,
        )
        db.add(version)
        await db.flush()
        return version, True

    async def list(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        limit: int,
        cursor: str | None,
    ) -> Page[ProgramVersion]:
        await self._projects.get(db, organization_id, project_id)
        stmt = (
            select(ProgramVersion)
            .where(ProgramVersion.organization_id == organization_id)
            .where(ProgramVersion.project_id == project_id)
        )
        after = decode_cursor(cursor)
        if after is not None:
            stmt = stmt.where(ProgramVersion.id < after)
        rows = list(await db.scalars(stmt.order_by(ProgramVersion.id.desc()).limit(limit + 1)))
        items = rows[:limit]
        has_more = len(rows) > limit
        return Page(items, encode_cursor(items[-1].id) if has_more and items else None)

    async def get(
        self, db: AsyncSession, organization_id: uuid.UUID, program_id: uuid.UUID
    ) -> ProgramVersion:
        program = await db.scalar(
            select(ProgramVersion)
            .where(ProgramVersion.id == program_id)
            .where(ProgramVersion.organization_id == organization_id)
        )
        if program is None:
            raise NotFoundError(NOT_FOUND)
        return program

    async def get_any(self, db: AsyncSession, program_id: uuid.UUID) -> ProgramVersion:
        """For the run worker, which acts for a run it has claimed (already scoped)."""
        program = await db.get(ProgramVersion, program_id)
        if program is None:
            raise NotFoundError(NOT_FOUND)
        return program
