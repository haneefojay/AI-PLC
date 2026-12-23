"""``runs.v1``: program versions, runs, reports, traces and usage (docs/specs/runs.md).

Everything is scoped to the session's active organisation: another organisation's programs and
runs answer 404. No route changes a run's outcome: only the run worker's evaluation does.
"""

from __future__ import annotations

import gzip
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Header, Query, Request, Response, status
from fastapi.responses import JSONResponse

from aiplc_core.kernel import idempotency
from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.errors import (
    EmailNotVerifiedError,
    RateLimitedError,
    ValidationFailedError,
)
from aiplc_core.kernel.http.deps import DbDep, KernelDep, MetaDep, UowDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.pagination import DEFAULT_LIMIT, MAX_LIMIT
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.modules.identity import CurrentUserDep
from aiplc_core.modules.organizations import Action, CurrentOrgDep, require
from aiplc_core.modules.runs.deps import RunsDep
from aiplc_core.modules.runs.drafts import draft_out
from aiplc_core.modules.runs.events import Outbox
from aiplc_core.modules.runs.internals import InternalValues
from aiplc_core.modules.runs.models import ProgramVersion, Run, RunMode
from aiplc_core.modules.runs.schemas import (
    AgentRunCreate,
    AnyProgramCreate,
    LadderProgramCreate,
    ProgramDraftEnvelope,
    ProgramDraftOut,
    ProgramDraftPut,
    ProgramLadder,
    ProgramPage,
    ProgramVersionOut,
    ProgramVersionSummary,
    RunCreate,
    RunOut,
    RunPage,
    RunReport,
    RunsUsage,
    UsageOut,
)
from aiplc_core.modules.runs.service import estimated_seconds_left
from aiplc_core.modules.usage import BudgetGuard
from aiplc_ladder import LadderModel

router = APIRouter(prefix="/v1", tags=["runs"])
programs_router = APIRouter(prefix="/v1", tags=["programs"])
usage_router = APIRouter(prefix="/v1/me", tags=["usage"])

IDEMPOTENCY_SCOPE = "runs.create"
SCENARIO_PATTERN = r"^[a-z0-9]+(-[a-z0-9]+)*$"


def _summary(program: ProgramVersion) -> dict[str, Any]:
    return {
        "id": program.id,
        "project_id": program.project_id,
        "organization_id": program.organization_id,
        "version": program.version,
        "label": program.label,
        "origin": program.origin,
        "scripted": program.scripted,
        "source_kind": program.source_kind,
        "sha256": program.sha256,
        "size_bytes": program.size_bytes,
        "created_by_user_id": program.created_by_user_id,
        "created_at": program.created_at,
    }


def _program_out(program: ProgramVersion) -> ProgramVersionOut:
    return ProgramVersionOut(**_summary(program), source=program.source)


def run_out(run: Run, queue_position: int | None = None) -> RunOut:
    return RunOut(
        id=run.id,
        organization_id=run.organization_id,
        project_id=run.project_id,
        program_id=run.program_id,
        spec_version_id=run.spec_version_id,
        verification_level=run.verification_level,
        program_sha256=run.program_sha256,
        plant_id=run.plant_id,
        plant_version=run.plant_version,
        scripted=run.scripted,
        mode=run.mode,  # pyright: ignore[reportArgumentType]
        lane=run.lane,  # pyright: ignore[reportArgumentType]
        status=run.status,  # pyright: ignore[reportArgumentType]
        failure_category=run.failure_category,  # pyright: ignore[reportArgumentType]
        seed=run.seed,
        time_limit_seconds=run.time_limit_seconds,
        queue_position=queue_position,
        scenarios_total=run.scenarios_total,
        scenarios_done=run.scenarios_done,
        current_scenario=run.current_scenario,
        estimated_seconds_left=estimated_seconds_left(run),
        cancel_requested_at=run.cancel_requested_at,
        last_event_seq=run.last_event_seq,
        created_by_user_id=run.created_by_user_id,
        created_at=run.created_at,
        started_at=run.started_at,
        finished_at=run.finished_at,
    )


# --- programs ---------------------------------------------------------------------------------


@programs_router.post(
    "/projects/{project_id}/programs",
    status_code=status.HTTP_201_CREATED,
    responses={
        200: {"model": ProgramVersionOut, "description": "Same program as the latest version"}
    }
    | responses_for(401, 403, 404, 409, 422),
)
async def save_program(
    project_id: uuid.UUID,
    body: AnyProgramCreate,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    response: Response,
) -> ProgramVersionOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    program, created = await module.programs.save(
        db,
        org.organization.id,
        project_id,
        source=None if isinstance(body, LadderProgramCreate) else body.source,
        ladder=body.ladder if isinstance(body, LadderProgramCreate) else None,
        label=body.label,
        created_by=org.user.id,
    )
    await db.commit()
    if not created:
        response.status_code = status.HTTP_200_OK
    return _program_out(program)


@programs_router.get("/projects/{project_id}/programs", responses=responses_for(401, 404, 422))
async def list_programs(
    project_id: uuid.UUID,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
) -> ProgramPage:
    page = await module.programs.list(
        db, org.organization.id, project_id, limit=limit, cursor=cursor
    )
    return ProgramPage(
        items=[ProgramVersionSummary(**_summary(p)) for p in page.items],
        next_cursor=page.next_cursor,
    )


@programs_router.get("/programs/{program_id}", responses=responses_for(401, 404))
async def get_program(
    program_id: uuid.UUID, org: CurrentOrgDep, module: RunsDep, db: DbDep
) -> ProgramVersionOut:
    return _program_out(await module.programs.get(db, org.organization.id, program_id))


@programs_router.get("/programs/{program_id}/ladder", responses=responses_for(401, 404))
async def get_program_ladder(
    program_id: uuid.UUID, org: CurrentOrgDep, module: RunsDep, db: DbDep
) -> ProgramLadder:
    """The program for the ladder view. An ST program has no ladder: the view shows its source."""
    program = await module.programs.get(db, org.organization.id, program_id)
    return ProgramLadder.model_validate(
        {
            "program_id": program.id,
            "source_kind": program.source_kind,
            "ladder": None
            if program.ladder_model is None
            else LadderModel.model_validate(program.ladder_model),
            "source": program.source,
            "source_map": program.ladder_source_map,
        }
    )


# --- program drafts (section 1a) ------------------------------------------------------------

DRAFT_WRITES = Window(limit=120, seconds=60)


async def _limit_draft_writes(kernel: Kernel, user_id: uuid.UUID) -> None:
    retry_after = await kernel.limiter.hit("draft_writes", str(user_id), DRAFT_WRITES)
    if retry_after is not None:
        raise RateLimitedError(
            "Too many draft saves. Try again shortly.", retry_after_seconds=retry_after
        )


@programs_router.get("/projects/{project_id}/program-draft", responses=responses_for(401, 404))
async def get_program_draft(
    project_id: uuid.UUID, org: CurrentOrgDep, module: RunsDep, db: DbDep
) -> ProgramDraftEnvelope:
    draft = await module.drafts.get(db, org.organization.id, project_id, user_id=org.user.id)
    return ProgramDraftEnvelope(
        draft=None if draft is None else ProgramDraftOut.model_validate(draft_out(draft))
    )


@programs_router.put(
    "/projects/{project_id}/program-draft",
    responses=responses_for(401, 403, 404, 409, 413, 422, 429),
)
async def put_program_draft(
    project_id: uuid.UUID,
    body: ProgramDraftPut,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    kernel: KernelDep,
) -> ProgramDraftOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    await _limit_draft_writes(kernel, org.user.id)
    draft = await module.drafts.put(
        db,
        org.organization.id,
        project_id,
        user_id=org.user.id,
        source=body.source,
        base_program_id=body.base_program_id,
        revision=body.revision,
    )
    out = ProgramDraftOut.model_validate(draft_out(draft))
    await db.commit()
    return out


@programs_router.delete(
    "/projects/{project_id}/program-draft",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(401, 403, 404, 409, 422, 429),
)
async def delete_program_draft(
    project_id: uuid.UUID,
    revision: Annotated[int, Query(ge=0)],
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    kernel: KernelDep,
) -> None:
    require(org.membership, Action.WORK_ON_PROJECTS)
    await _limit_draft_writes(kernel, org.user.id)
    await module.drafts.delete(
        db, org.organization.id, project_id, user_id=org.user.id, revision=revision
    )
    await db.commit()


# --- runs -------------------------------------------------------------------------------------


def _check_key(key: str) -> None:
    if idempotency.KEY_PATTERN.fullmatch(key) is None:
        raise ValidationFailedError(
            "The Idempotency-Key header is invalid.",
            details=[
                {
                    "location": ["header", idempotency.HEADER],
                    "message": "8 to 128 characters from A-Z a-z 0-9 . _ : -",
                    "type": "idempotency_key",
                }
            ],
        )


@router.post(
    "/runs",
    status_code=status.HTTP_202_ACCEPTED,
    # Documents the 202 body; an idempotent replay returns the stored body as a JSONResponse.
    response_model=RunOut,
    responses=responses_for(401, 403, 404, 409, 422, 429),
)
async def create_run(
    body: RunCreate | AgentRunCreate,
    org: CurrentOrgDep,
    module: RunsDep,
    uow: UowDep,
    meta: MetaDep,
    kernel: KernelDep,
    idempotency_key: Annotated[str | None, Header(alias=idempotency.HEADER, max_length=256)] = None,
) -> Any:
    if org.user.email_verified_at is None:
        raise EmailNotVerifiedError()
    require(org.membership, Action.WORK_ON_PROJECTS)
    db = uow.session
    claim: idempotency.IdempotencyClaim | None = None
    if idempotency_key is not None:
        _check_key(idempotency_key)
        claimed = await idempotency.claim(
            db,
            scope=IDEMPOTENCY_SCOPE,
            user_id=org.user.id,
            key=idempotency_key,
            request_sha256=idempotency.request_hash(body.model_dump(mode="json")),
        )
        if isinstance(claimed, idempotency.StoredResponse):
            await db.rollback()
            return JSONResponse(status_code=claimed.status, content=claimed.body)
        claim = claimed
    outbox = Outbox()
    run = await module.runs.create(
        uow,
        outbox,
        meta,
        organization_id=org.organization.id,
        user_id=org.user.id,
        program_id=body.program_id if isinstance(body, RunCreate) else None,
        spec_version_id=body.spec_version_id if isinstance(body, AgentRunCreate) else None,
        plant_id=body.plant_id,
        seed=body.seed,
        mode=RunMode(body.mode),
    )
    positions = await module.runs.queue_positions(db, [run])
    out = run_out(run, positions.get(run.id))
    if claim is not None:
        await claim.complete(db, status.HTTP_202_ACCEPTED, out.model_dump(mode="json"))
    await uow.commit()
    await outbox.publish(kernel.redis)
    return out


@router.get("/runs/{run_id}", responses=responses_for(401, 404))
async def get_run(run_id: uuid.UUID, org: CurrentOrgDep, module: RunsDep, db: DbDep) -> RunOut:
    run = await module.runs.get(db, org.organization.id, run_id)
    positions = await module.runs.queue_positions(db, [run])
    return run_out(run, positions.get(run.id))


@router.get("/projects/{project_id}/runs", responses=responses_for(401, 404, 422))
async def list_runs(
    project_id: uuid.UUID,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    program_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
) -> RunPage:
    page = await module.runs.list(
        db, org.organization.id, project_id, program_id=program_id, limit=limit, cursor=cursor
    )
    positions = await module.runs.queue_positions(db, page.items)
    return RunPage(
        items=[run_out(run, positions.get(run.id)) for run in page.items],
        next_cursor=page.next_cursor,
    )


@router.post(
    "/runs/{run_id}/cancel",
    status_code=status.HTTP_202_ACCEPTED,
    responses=responses_for(401, 403, 404, 409),
)
async def cancel_run(
    run_id: uuid.UUID,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    meta: MetaDep,
    kernel: KernelDep,
) -> RunOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    outbox = Outbox()
    run = await module.runs.cancel(
        db,
        outbox,
        meta,
        organization_id=org.organization.id,
        user_id=org.user.id,
        run_id=run_id,
    )
    out = run_out(run)
    await db.commit()
    await outbox.publish(kernel.redis)
    return out


@router.get("/runs/{run_id}/report", responses=responses_for(401, 404, 409))
async def get_report(
    run_id: uuid.UUID, org: CurrentOrgDep, module: RunsDep, db: DbDep
) -> RunReport:
    run = await module.runs.get(db, org.organization.id, run_id)
    return RunReport.model_validate(await module.reports.build(db, run))


@router.get(
    "/runs/{run_id}/trace",
    responses={
        200: {
            "description": "The scenario's stored `trace.v1` document",
            "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Trace"}}},
        }
    }
    | responses_for(401, 404, 422),
    response_class=Response,
)
async def get_trace(
    run_id: uuid.UUID,
    request: Request,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    scenario: Annotated[str, Query(min_length=1, max_length=64, pattern=SCENARIO_PATTERN)],
) -> Response:
    run = await module.runs.get(db, org.organization.id, run_id)
    headers = {"Cache-Control": "private, max-age=31536000, immutable", "Vary": "Accept-Encoding"}
    if "gzip" in request.headers.get("accept-encoding", "").lower():
        stored = await module.traces.load_gzip(db, run.id, scenario)
        headers |= {"Content-Encoding": "gzip", "ETag": f'"{stored.sha256}"'}
        return Response(stored.gzip_bytes, media_type="application/json", headers=headers)
    trace = await module.traces.load(db, run.id, scenario)
    headers["ETag"] = f'"{trace.sha256}"'
    return Response(trace.text.encode("utf-8"), media_type="application/json", headers=headers)


@router.get(
    "/runs/{run_id}/internal-values",
    responses={
        200: {
            "description": "The scenario's `internal-values.v1` record",
            "model": InternalValues,
        }
    }
    | responses_for(401, 404, 422),
    response_class=Response,
)
async def get_internal_values(
    run_id: uuid.UUID,
    request: Request,
    org: CurrentOrgDep,
    module: RunsDep,
    db: DbDep,
    scenario: Annotated[str, Query(min_length=1, max_length=64, pattern=SCENARIO_PATTERN)],
) -> Response:
    """What the PLC held inside while the scenario ran, for the ladder view. Display only.

    404 when nothing was recorded: ST programs, runs from before this was added, failed reads.
    """
    run = await module.runs.get(db, org.organization.id, run_id)
    data = await module.internals.load_gzip(db, run.id, scenario)
    headers = {"Cache-Control": "private, max-age=31536000, immutable", "Vary": "Accept-Encoding"}
    if "gzip" in request.headers.get("accept-encoding", "").lower():
        headers["Content-Encoding"] = "gzip"
    else:
        data = gzip.decompress(data)
    return Response(data, media_type="application/json", headers=headers)


# --- usage ------------------------------------------------------------------------------------


@usage_router.get("/usage", responses=responses_for(401))
async def get_usage(
    user: CurrentUserDep, org: CurrentOrgDep, module: RunsDep, db: DbDep, kernel: KernelDep
) -> UsageOut:
    usage = await module.runs.usage(db, user_id=user.id, organization_id=org.organization.id)
    return UsageOut(
        ai=await BudgetGuard(kernel).summary(db, user.id),
        runs=RunsUsage(
            day=usage.day,  # pyright: ignore[reportArgumentType]
            used_today=usage.used_today,
            daily_limit=usage.daily_limit,
            remaining_today=max(0, usage.daily_limit - usage.used_today),
            active=usage.active,
            concurrent_limit=usage.concurrent_limit,
            long_active=usage.long_active,
            long_concurrent_limit=usage.long_concurrent_limit,
            resets_at=usage.resets_at,
        ),
    )
