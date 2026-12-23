"""``export.v1``: download a program version (docs/specs/export.md)."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response

from aiplc_core.kernel.errors import RateLimitedError
from aiplc_core.kernel.http.deps import DbDep, KernelDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.modules.exports.schemas import ExportFormat, ProgramExports
from aiplc_core.modules.exports.service import ExportService
from aiplc_core.modules.organizations import CurrentOrgDep


def get_exports(request: Request) -> ExportService:
    service: ExportService = request.app.state.modules.exports
    return service


async def enforce_limit(org: CurrentOrgDep, kernel: KernelDep) -> None:
    """Both operations share one limit per user."""
    window = Window(kernel.settings.export_rate_limit, kernel.settings.export_rate_window_seconds)
    retry_after = await kernel.limiter.hit("export_user", str(org.user.id), window)
    if retry_after is not None:
        raise RateLimitedError(
            "Too many export requests. Try again shortly.", retry_after_seconds=retry_after
        )


ExportsDep = Annotated[ExportService, Depends(get_exports)]

router = APIRouter(
    prefix="/v1/programs/{program_id}",
    tags=["exports"],
    dependencies=[Depends(enforce_limit)],
    responses=responses_for(401, 404, 429),
)

_FILE: dict[str, Any] = {
    "description": "The file, as an attachment. Its name is in `Content-Disposition`.",
    "content": {
        "text/plain": {"schema": {"type": "string"}},
        "application/xml": {"schema": {"type": "string"}},
    },
}


@router.get("/exports")
async def get_program_exports(
    program_id: uuid.UUID, org: CurrentOrgDep, exports: ExportsDep, db: DbDep
) -> ProgramExports:
    """What an export will say about this program, and which formats it has.

    Show the verification before a download. A format that is not available has its reasons.
    """
    return await exports.describe(db, org.organization.id, program_id)


@router.get(
    "/export",
    response_class=Response,
    responses={200: _FILE} | responses_for(409, 422),
)
async def export_program(
    program_id: uuid.UUID,
    org: CurrentOrgDep,
    exports: ExportsDep,
    db: DbDep,
    file_format: Annotated[ExportFormat, Query(alias="format")],
) -> Response:
    """Download the program as Structured Text or PLCopen XML (Structured Text bodies).

    A program that failed or was not verified can be exported too; the file says so first.
    """
    file = await exports.export(db, org.organization.id, program_id, file_format)
    return Response(
        content=file.content,
        media_type=file.media_type,
        headers={"Content-Disposition": f'attachment; filename="{file.filename}"'},
    )
