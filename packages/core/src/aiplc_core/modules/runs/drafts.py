"""Program drafts (docs/specs/runs.md section 1a): one per user and project, private to the user.

Every write is a compare-and-set on ``revision`` in one statement, so two tabs or devices can
never both win; the loser gets ``409 conflict`` with the stored draft to show beside its own.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, PayloadTooLargeError, ValidationFailedError
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs.models import ProgramDraft, ProgramVersion
from aiplc_core.modules.runs.programs import MAX_SOURCE_BYTES, source_sha256
from aiplc_core.modules.runs.schemas import ProgramDraftOut

STALE = "Your draft changed in another tab or device."
ARCHIVED_DRAFT = "This project is archived. Restore it to edit the draft."


def draft_out(draft: ProgramDraft) -> dict[str, Any]:
    return {
        "project_id": draft.project_id,
        "source": draft.source,
        "sha256": draft.sha256,
        "size_bytes": draft.size_bytes,
        "base_program_id": draft.base_program_id,
        "revision": draft.revision,
        "updated_at": draft.updated_at,
    }


class DraftConflictError(ConflictError):
    """A stale revision: ``details`` carries the stored draft (or null) for the client."""

    def __init__(self, current: ProgramDraft | None) -> None:
        stored = (
            None
            if current is None
            else ProgramDraftOut.model_validate(draft_out(current)).model_dump(mode="json")
        )
        super().__init__(STALE, details=[{"current": stored}])


class DraftService:
    def __init__(self, projects: ProjectService) -> None:
        self._projects = projects

    async def _stored(
        self, db: AsyncSession, user_id: uuid.UUID, project_id: uuid.UUID
    ) -> ProgramDraft | None:
        return await db.scalar(
            select(ProgramDraft)
            .where(ProgramDraft.user_id == user_id)
            .where(ProgramDraft.project_id == project_id)
            .execution_options(populate_existing=True)
        )

    async def get(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        user_id: uuid.UUID,
    ) -> ProgramDraft | None:
        await self._projects.get(db, organization_id, project_id)
        return await self._stored(db, user_id, project_id)

    async def put(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        user_id: uuid.UUID,
        source: str,
        base_program_id: uuid.UUID | None,
        revision: int,
    ) -> ProgramDraft:
        size = len(source.encode("utf-8"))
        if size > MAX_SOURCE_BYTES:
            raise PayloadTooLargeError("The program is larger than 64 KiB.")
        project = await self._projects.get(db, organization_id, project_id)
        if project.archived_at is not None:
            raise ConflictError(ARCHIVED_DRAFT)
        if base_program_id is not None:
            base = await db.scalar(
                select(ProgramVersion.id)
                .where(ProgramVersion.id == base_program_id)
                .where(ProgramVersion.project_id == project_id)
            )
            if base is None:
                raise ValidationFailedError(
                    details=[
                        {
                            "location": ["body", "base_program_id"],
                            "message": "Not a version of this project.",
                            "type": "base_program",
                        }
                    ]
                )
        values = {
            "source": source,
            "sha256": source_sha256(source),
            "size_bytes": size,
            "base_program_id": base_program_id,
            "updated_at": utcnow(),
        }
        if revision == 0:
            # Create only when there is none; a concurrent create loses on the unique index.
            stmt = (
                pg_insert(ProgramDraft)
                .values(
                    organization_id=organization_id,
                    project_id=project_id,
                    user_id=user_id,
                    revision=1,
                    **values,
                )
                .on_conflict_do_nothing(index_elements=["user_id", "project_id"])
                .returning(ProgramDraft.id)
            )
        else:
            stmt = (
                update(ProgramDraft)
                .where(ProgramDraft.user_id == user_id)
                .where(ProgramDraft.project_id == project_id)
                .where(ProgramDraft.revision == revision)
                .values(revision=ProgramDraft.revision + 1, **values)
                .returning(ProgramDraft.id)
            )
        written = await db.scalar(stmt)
        stored = await self._stored(db, user_id, project_id)
        if written is None or stored is None:
            raise DraftConflictError(stored)
        return stored

    async def delete(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        project_id: uuid.UUID,
        *,
        user_id: uuid.UUID,
        revision: int,
    ) -> None:
        project = await self._projects.get(db, organization_id, project_id)
        if project.archived_at is not None:
            raise ConflictError(ARCHIVED_DRAFT)
        stored = await self._stored(db, user_id, project_id)
        if stored is None:
            return
        deleted = await db.scalar(
            delete(ProgramDraft)
            .where(ProgramDraft.id == stored.id)
            .where(ProgramDraft.revision == revision)
            .returning(ProgramDraft.id)
        )
        if deleted is None:
            raise DraftConflictError(await self._stored(db, user_id, project_id))


async def delete_member_drafts(
    db: AsyncSession, *, user_id: uuid.UUID, organization_id: uuid.UUID
) -> None:
    """A user stopped being a member: their drafts in that organisation go (section 1a)."""
    await db.execute(
        delete(ProgramDraft)
        .where(ProgramDraft.user_id == user_id)
        .where(ProgramDraft.organization_id == organization_id)
    )


__all__ = ["DraftConflictError", "DraftService", "delete_member_drafts", "draft_out"]
