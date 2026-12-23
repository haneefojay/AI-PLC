"""Program versions (docs/specs/runs.md section 1): immutable snapshots of a program.

A version always holds Structured Text. A ladder version also holds the model it was compiled from.
"""

from __future__ import annotations

import hashlib
import uuid
from dataclasses import asdict

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError, NotFoundError, PayloadTooLargeError
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.modules.ladder import compile_model
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs.models import ProgramOrigin, ProgramVersion, SourceKind
from aiplc_ladder import LadderModel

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
        source: str | None = None,
        ladder: LadderModel | None = None,
        label: str | None,
        created_by: uuid.UUID,
        origin: ProgramOrigin = ProgramOrigin.MANUAL,
        scripted: bool | None = False,
    ) -> tuple[ProgramVersion, bool]:
        """Save ``source`` or ``ladder`` as a new version.

        Returns the version and whether it was created (False: same as the latest). A ladder is
        compiled here, so its ST can never disagree with it. ``scripted`` is the value of the run
        that wrote it (runs.md section 10b).
        """
        if (source is None) == (ladder is None):
            raise ValueError("Save either a source or a ladder")
        document = source_map = None
        if ladder is not None:
            compiled = compile_model(ladder)
            source = compiled.source
            document = ladder.model_dump(mode="json")
            source_map = [asdict(lines) for lines in compiled.source_map]
        assert source is not None  # noqa: S101 - one of the two was given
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
        # A double-clicked Save. The ST of a ladder program saved unchanged is still that program.
        unchanged = (
            latest is not None
            and latest.sha256 == sha
            # Ladders saved before B9 have no "times".
            and (
                document is None
                or (latest.ladder_model and {"times": [], **latest.ladder_model}) == document
            )
        )
        if origin is ProgramOrigin.MANUAL and latest is not None and unchanged:
            return latest, False
        version = ProgramVersion(
            organization_id=organization_id,
            project_id=project_id,
            version=(latest.version + 1) if latest is not None else 1,
            label=label,
            origin=origin.value,
            scripted=scripted,
            sha256=sha,
            size_bytes=size,
            source=source,
            source_kind=(SourceKind.ST if document is None else SourceKind.LADDER).value,
            ladder_model=document,
            ladder_source_map=source_map,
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
