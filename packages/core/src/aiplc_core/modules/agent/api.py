"""io-spec.v1 and agent.v1. One optimistic revision serialises human and streamed edits."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request
from fastapi.sse import EventSourceResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_agent.engine import EXAMPLE, Reply, prompt, suspicious
from aiplc_core.kernel.errors import (
    ConflictError,
    EmailNotVerifiedError,
    ForbiddenError,
    NotFoundError,
    RateLimitedError,
    ValidationFailedError,
)
from aiplc_core.kernel.http.deps import DbDep, MetaDep, UowDep
from aiplc_core.kernel.http.errors import ERROR_RESPONSES, responses_for
from aiplc_core.kernel.ids import uuid7_timestamp_ms
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.modules import audit
from aiplc_core.modules.organizations import Action, CurrentOrgDep, require
from aiplc_core.modules.plants import PlantDetail, PlantEvent, ProjectPlant, plant_detail
from aiplc_core.modules.runs import AgentStopError, ReportCompile, ReportFailure, Run
from aiplc_simulator.composer import CompositionValidator, PlantComposer, catalogue

from .bench import IOSpec, bench, validate
from .models import Conversation, LogEntry, Message, Round, Snapshot
from .proposal import JOB
from .service import AgentService

AGENT_ERRORS = responses_for(401, 403, 404, 409, 422, 429)
router = APIRouter(prefix="/v1", tags=["agent"], responses=AGENT_ERRORS)
SPEC = "/projects/{project_id}/spec"


def get_agent(request: Request) -> AgentService:
    service: AgentService = request.app.state.modules.agent
    return service


AgentDep = Annotated[AgentService, Depends(get_agent)]


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)


class PlantChoice(Revision):
    plant_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        description="Omitted keeps the chosen plant, null means no plant (level 1).",
    )

    def plant_or(self, current: str | None) -> str | None:
        return self.plant_id if "plant_id" in self.model_fields_set else current


class Edit(PlantChoice):
    draft: IOSpec


class Send(PlantChoice):
    message: str = Field(min_length=1, max_length=4000, pattern=r"\S")


class Version(BaseModel):
    id: uuid.UUID
    spec: IOSpec
    plant_id: str | None
    created_at: datetime


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str
    created_at: datetime


class State(Revision):
    draft: IOSpec | None
    plant_id: str | None
    messages: list[Turn]
    versions: list[Version]


class Event(BaseModel):
    type: Literal["delta", "done", "error"]
    text: str | None = None
    revision: int | None = None
    code: str | None = None


def created_at(row_id: uuid.UUID) -> datetime:
    return datetime.fromtimestamp(uuid7_timestamp_ms(row_id) / 1000, UTC)


def version_out(snap: Snapshot) -> Version:
    return Version(
        id=snap.id, spec=snap.spec, plant_id=snap.plant_id, created_at=created_at(snap.id)
    )


async def current(
    db: AsyncSession, project: uuid.UUID, revision: int | None = None
) -> Conversation:
    if revision is not None:
        await db.execute(
            select(func.pg_advisory_xact_lock(func.hashtextextended(f"spec:{project}", 0)))
        )
    row = await db.scalar(
        select(Conversation)
        .where(Conversation.project_id == project)
        .execution_options(populate_existing=True)
    )
    if not row:
        row = Conversation(project_id=project, revision=0)
        if revision is not None:
            db.add(row)
            await db.flush()
    if revision is not None and revision != row.revision:
        raise ConflictError("Reload the current draft.")
    return row


async def editable(project_id: uuid.UUID, org: CurrentOrgDep, agent: AgentDep, db: DbDep) -> None:
    require(org.membership, Action.WORK_ON_PROJECTS)
    project = await agent.projects.get(db, org.organization.id, project_id)
    if project.archived_at:
        raise ConflictError("Project is archived.")


async def state(db: AsyncSession, row: Conversation) -> State:
    messages = await db.scalars(
        select(Message).where(Message.conversation_id == row.id).order_by(Message.id)
    )
    versions = await db.scalars(
        select(Snapshot).where(Snapshot.project_id == row.project_id).order_by(Snapshot.id)
    )
    return State(
        revision=row.revision,
        draft=row.draft,
        plant_id=row.plant_id,
        messages=[
            Turn.model_validate({"role": m.role, "text": m.text, "created_at": created_at(m.id)})
            for m in messages
        ],
        versions=[version_out(v) for v in versions],
    )


@router.get(SPEC)
async def read_spec(project_id: uuid.UUID, agent: AgentDep, org: CurrentOrgDep, db: DbDep) -> State:
    await agent.projects.get(db, org.organization.id, project_id)
    return await state(db, await current(db, project_id))


@router.patch(SPEC, dependencies=[Depends(editable)])
async def edit_spec(project_id: uuid.UUID, body: Edit, db: DbDep, agent: AgentDep) -> State:
    row = await current(db, project_id, body.revision)
    plant_id = body.plant_or(row.plant_id)
    draft = agent.pin(body.draft, plant_id)
    validate(draft)
    row.plant_id = plant_id
    row.draft = draft
    row.revision += 1
    result = await state(db, row)
    await db.commit()
    return result


@router.post(SPEC + "/confirm", dependencies=[Depends(editable)])
async def confirm_spec(
    project_id: uuid.UUID, body: Revision, db: DbDep, org: CurrentOrgDep
) -> Version:
    row = await current(db, project_id, body.revision)
    if not row.draft:
        raise ValidationFailedError("No draft to confirm.")
    bench(row.draft)
    flagged = await db.scalar(
        select(Message.id).where(Message.conversation_id == row.id, Message.suspicious).limit(1)
    )
    snap = Snapshot(
        project_id=project_id,
        organization_id=org.organization.id,
        spec=row.draft,
        plant_id=row.plant_id,
        suspicious=bool(flagged) or suspicious(row.draft),
    )
    row.revision += 1
    db.add(snap)
    await db.commit()
    return version_out(snap)


@router.get(SPEC + "/versions/{version_id}/bench")
async def read_bench(
    project_id: uuid.UUID,
    version_id: uuid.UUID,
    agent: AgentDep,
    org: CurrentOrgDep,
    db: DbDep,
    plant_id: str | None = None,
) -> PlantDetail:
    """A confirmed version's scripted bench or its pinned level 2 plant with fixed checks."""
    snap = await db.scalar(
        select(Snapshot).where(
            Snapshot.id == version_id,
            Snapshot.project_id == project_id,
            Snapshot.organization_id == org.organization.id,
        )
    )
    if not snap:
        raise NotFoundError()
    if plant_id is not None:
        return plant_detail(await ProjectPlant.confirmed(db, project_id, version_id, plant_id))
    return plant_detail(bench(snap.spec))


async def prepare_turn(
    project_id: uuid.UUID,
    body: Send,
    db: DbDep,
    org: CurrentOrgDep,
    agent: AgentDep,
    _access: Annotated[None, Depends(editable)],
) -> tuple[uuid.UUID, str, str | None]:
    if org.user.email_verified_at is None:
        raise EmailNotVerifiedError()
    retry = await agent.kernel.limiter.hit("spec", str(org.user.id), Window(10, 60))
    if retry is not None:
        raise RateLimitedError(retry_after_seconds=retry)
    row = await current(db, project_id, body.revision)
    history = await state(db, row)
    if len(history.messages) >= 80:
        raise ValidationFailedError("Conversation limit reached.")
    conversation = row.id
    plant_id = body.plant_or(row.plant_id)
    plant = agent.pinned(plant_id)
    await db.commit()
    payload = prompt(
        "spec",
        example=EXAMPLE,
        message=body.message,
        messages=[m.model_dump(include={"role", "text"}) for m in history.messages],
        draft=agent.pin(history.draft, plant_id) if history.draft else None,
        plant=plant,
    )

    return conversation, payload, plant_id


# FastAPI assigns the route's media type to additional response models. Errors
# before the first event use the same JSON envelope as ordinary HTTP routes.
MESSAGE_RESPONSES: dict[int | str, dict[str, Any]] = {
    code: {
        "description": response["description"],
        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/ErrorResponse"}}},
    }
    for code, response in (ERROR_RESPONSES | AGENT_ERRORS).items()
}
# Keep FastAPI's typed itemSchema and document the wire format for OpenAPI 3.1 clients.
MESSAGE_RESPONSES[200] = {"content": {"text/event-stream": {"schema": {"type": "string"}}}}


@router.post(SPEC + "/messages", response_class=EventSourceResponse, responses=MESSAGE_RESPONSES)
async def send_message(
    project_id: uuid.UUID,
    body: Send,
    db: DbDep,
    org: CurrentOrgDep,
    agent: AgentDep,
    turn: Annotated[tuple[uuid.UUID, str, str | None], Depends(prepare_turn)],
) -> AsyncIterator[Event]:
    conversation, payload, plant_id = turn

    async def events() -> AsyncIterator[Event]:
        try:
            raw = await agent.converse(org.organization.id, org.user.id, payload, conversation)
            reply = Reply.model_validate_json(raw)
            draft = None if reply.draft is None else agent.pin(reply.draft, plant_id)
            if draft is not None:
                validate(draft)
            await editable(project_id, org, agent, db)
            latest = await current(db, project_id, body.revision)
            for role, text in [("user", body.message), ("assistant", reply.text)]:
                db.add(
                    Message(
                        conversation_id=conversation,
                        role=role,
                        text=text,
                        suspicious=suspicious(text),
                    )
                )
            if draft is None and latest.draft is not None and plant_id != latest.plant_id:
                draft = agent.pin(latest.draft, plant_id)
            if draft is not None:
                latest.draft = draft
            latest.plant_id = plant_id
            latest.revision += 1
            await db.commit()
            for start in range(0, len(reply.text), 64):
                yield Event(type="delta", text=reply.text[start : start + 64])
            yield Event(type="done", revision=latest.revision)
        except AgentStopError as exc:
            yield Event(type="error", code=str(exc))
        except ConflictError:
            yield Event(type="error", code="conflict")
        except (ValueError, ValidationFailedError):
            yield Event(type="error", code="invalid_reply")

    async for event in events():
        yield event


async def agent_run(run_id: uuid.UUID, agent: AgentDep, org: CurrentOrgDep, db: DbDep) -> Run:
    run = await agent.runs.runs.get(db, org.organization.id, run_id)
    if run.mode != "agent":
        raise NotFoundError()
    return run


RunDep = Annotated[Run, Depends(agent_run)]


class FailedCheck(BaseModel):
    scenario: str
    id: str
    text: str | None = None
    failures: list[ReportFailure]


class Attempt(BaseModel):
    round: int
    program_id: uuid.UUID
    compile: ReportCompile | None
    failures: list[FailedCheck]
    selected: bool


@router.get("/runs/{run_id}/rounds")
async def rounds(run_id: uuid.UUID, run: RunDep, db: DbDep) -> list[Attempt]:
    rows = await db.scalars(select(Round).where(Round.run_id == run.id).order_by(Round.number))
    return [
        Attempt(
            round=r.number,
            program_id=r.program_id,
            compile=(r.result or {}).get("compile"),
            failures=(r.result or {}).get("failures", []),
            selected=run.provenance.get("selected_round") == r.number,
        )
        for r in rows
    ]


@router.get("/runs/{run_id}/explanation")
async def explanation(run_id: uuid.UUID, run: RunDep, db: DbDep) -> dict[str, str | None]:
    return {
        "explanation": await db.scalar(
            select(Round.explanation).where(
                Round.run_id == run.id, Round.number == run.provenance.get("selected_round")
            )
        )
    }


@router.get("/runs/{run_id}/agent-log")
async def agent_log(
    run_id: uuid.UUID, run: RunDep, org: CurrentOrgDep, agent: AgentDep, db: DbDep
) -> dict[str, list[dict[str, Any]]]:
    if run.created_by_user_id != org.user.id:
        raise ForbiddenError()
    logs = await db.scalars(
        select(LogEntry.entry).where(LogEntry.run_id == run.id).order_by(LogEntry.id)
    )
    return {
        "tools": await agent.runs.runs.tool_activity(db, run),
        "entries": list(logs),
        "usage": await agent.budget.entries(db, run.id),
    }


PLANT = "/projects/{project_id}/plant"


class Propose(Revision):
    spec_version_id: uuid.UUID


class ChangePlant(Revision):
    components: list[dict[str, Any]] = Field(min_length=1, max_length=32)


class PlantState(Revision):
    status: Literal["empty", "proposing", "failed", "draft", "confirmed"]
    spec_version_id: uuid.UUID | None = None
    detail: PlantDetail | None = None
    components: list[dict[str, Any]] | None = None


def plant_state(row: ProjectPlant | None) -> PlantState:
    if not row:
        return PlantState(revision=0, status="empty")
    return PlantState.model_validate(
        dict(
            revision=row.revision,
            status="proposing" if row.status == "generating" else row.status,
            spec_version_id=row.spec_version_id,
            components=row.document["components"] if row.document else None,
            detail=plant_detail(CompositionValidator.validate(row.document))
            if row.document
            else None,
        )
    )


@router.get("/plant-components")
async def plant_components(_org: CurrentOrgDep) -> dict[str, Any]:
    return catalogue()


@router.get(PLANT)
async def read_plant(
    project_id: uuid.UUID, agent: AgentDep, org: CurrentOrgDep, db: DbDep
) -> PlantState:
    await agent.projects.get(db, org.organization.id, project_id)
    return plant_state(await ProjectPlant.latest(db, project_id))


async def save_plant(
    row: ProjectPlant, event: PlantEvent, uow: UowDep, meta: MetaDep, org: CurrentOrgDep
) -> PlantState:
    audit.record(
        uow.session,
        event,
        meta,
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        details={
            "project_id": str(row.project_id),
            "plant": row.plant_id,
            "revision": row.revision,
        },
    )
    result = plant_state(row)
    await uow.commit()
    return result


@router.post(PLANT + "/propose", dependencies=[Depends(editable)], status_code=202)
async def request_proposal(
    project_id: uuid.UUID,
    body: Propose,
    org: CurrentOrgDep,
    agent: AgentDep,
    uow: UowDep,
    meta: MetaDep,
) -> PlantState:
    if org.user.email_verified_at is None:
        raise EmailNotVerifiedError()
    retry = await agent.kernel.limiter.hit("plant", str(org.user.id), Window(10, 60))
    if retry is not None:
        raise RateLimitedError(retry_after_seconds=retry)
    db = uow.session
    await ProjectPlant.latest(db, project_id, body.revision)
    snap = await db.get(Snapshot, body.spec_version_id)
    if not snap or snap.project_id != project_id or snap.organization_id != org.organization.id:
        raise NotFoundError()
    if snap.plant_id or len(bench(snap.spec).spec.scenarios) >= 16:
        raise ValidationFailedError("Choose an unmodelled spec with space for a fault scenario.")
    row = ProjectPlant(
        project_id=project_id,
        spec_version_id=snap.id,
        revision=body.revision + 1,
        status="proposing",
    )
    db.add(row)
    await db.flush()
    uow.enqueue_after_commit(
        JOB, dict(id=row.id.hex, project=str(project_id), user=str(org.user.id))
    )
    return await save_plant(row, PlantEvent.PROPOSE, uow, meta, org)


async def draft_plant(db: AsyncSession, project: uuid.UUID, revision: int) -> ProjectPlant:
    row = await ProjectPlant.latest(db, project, revision)
    if not row or row.status != "draft" or not row.document:
        raise ConflictError("No editable plant draft.")
    return row


@router.patch(PLANT, dependencies=[Depends(editable)], max_body_size=262144)
async def edit_plant(
    project_id: uuid.UUID, body: ChangePlant, uow: UowDep, meta: MetaDep, org: CurrentOrgDep
) -> PlantState:
    row = await draft_plant(uow.session, project_id, body.revision)
    snap = await uow.session.get(Snapshot, row.spec_version_id)
    if not snap or not row.document:
        raise NotFoundError()
    try:
        updated = PlantComposer.compose(bench(snap.spec), row.plant_id, body.components)
    except (ValueError, OverflowError) as exc:
        raise ValidationFailedError("Invalid component parameters.") from exc

    def topology(parts: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {
                **part,
                "params": {
                    k: v for k, v in part.get("params", {}).items() if k in ("tank", "into")
                },
            }
            for part in parts
        ]

    if topology(body.components) != topology(row.document["components"]):
        raise ValidationFailedError("Only parameters can be edited.")
    row.document = updated.document
    row.revision += 1
    return await save_plant(row, PlantEvent.EDIT, uow, meta, org)


@router.post(PLANT + "/confirm", dependencies=[Depends(editable)])
async def confirm_plant(
    project_id: uuid.UUID, body: Revision, uow: UowDep, meta: MetaDep, org: CurrentOrgDep
) -> PlantState:
    row = await draft_plant(uow.session, project_id, body.revision)
    row.status = "confirmed"
    row.revision += 1
    return await save_plant(row, PlantEvent.CONFIRM, uow, meta, org)
