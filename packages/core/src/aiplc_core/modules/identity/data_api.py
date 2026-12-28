"""Account endpoints mounted by the /me router."""

from collections.abc import Iterator
from tempfile import TemporaryFile
from typing import BinaryIO
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import APIRouter, Response
from sqlalchemy import select
from starlette.background import BackgroundTask
from starlette.responses import StreamingResponse

from aiplc_core.kernel.errors import RateLimitedError
from aiplc_core.kernel.http.deps import DbDep, KernelDep, MetaDep, SettingsDep, UowDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.modules.audit import record

from .audit import AuditType
from .cookies import clear_session_cookie
from .deps import IdentityDep, RecentAuthDep, SessionDep
from .models import TermsAcceptance
from .services.data import PolicyStatus, PolicyVersions, accept

router = APIRouter(prefix="/v1/me")


def chunks(file: BinaryIO) -> Iterator[bytes]:
    with file:
        while chunk := file.read(65536):
            yield chunk


@router.get(
    "/export",
    response_class=StreamingResponse,
    responses={
        **responses_for(401, 403, 429),
        200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}},
    },
)
async def export(
    auth: RecentAuthDep, identity: IdentityDep, db: DbDep, kernel: KernelDep, meta: MetaDep
) -> StreamingResponse:
    retry = await kernel.limiter.hit("account_export", str(auth.user.id), Window(3, 600))
    if retry:
        raise RateLimitedError(retry_after_seconds=retry)
    out = TemporaryFile()  # noqa: SIM115 - ownership passes to the streaming response
    try:
        with ZipFile(out, "w", compression=ZIP_DEFLATED) as archive:
            await identity.data.export(db, auth.user, archive, meta)
        out.seek(0)
        return StreamingResponse(
            chunks(out),
            media_type="application/zip",
            headers={
                "Cache-Control": "private, no-store",
                "Content-Disposition": 'attachment; filename="zoralogic.zip"',
            },
            background=BackgroundTask(out.close),
        )
    except BaseException:
        out.close()
        raise


@router.get("/terms", responses=responses_for(401))
async def terms_history(auth: SessionDep, db: DbDep, response: Response) -> list[PolicyStatus]:
    response.headers["Cache-Control"] = "private, no-store"
    rows = await db.scalars(
        select(TermsAcceptance)
        .where(TermsAcceptance.user_id == auth.user.id)
        .order_by(TermsAcceptance.accepted_at.desc())
    )
    return [PolicyStatus.model_validate(row, from_attributes=True) for row in rows]


@router.post("/terms", status_code=204, responses=responses_for(401, 403, 409, 422))
async def accept_terms(auth: SessionDep, body: PolicyVersions, db: DbDep, meta: MetaDep) -> None:
    await accept(db, auth.user.id, body, meta)


@router.delete("", status_code=204, responses=responses_for(401, 403, 409))
async def request_deletion(
    auth: RecentAuthDep,
    identity: IdentityDep,
    kernel: KernelDep,
    uow: UowDep,
    meta: MetaDep,
    response: Response,
    settings: SettingsDep,
) -> None:
    await identity.data.schedule(uow, kernel, auth.user, identity)
    record(uow.session, AuditType.REQUESTED, meta, actor_user_id=auth.user.id)
    await uow.commit()
    clear_session_cookie(response, settings)
