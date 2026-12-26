"""Request and response bodies of ``runs.v1`` (docs/specs/runs.md)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal, cast

from pydantic import BaseModel, ConfigDict, Discriminator, Field, Tag

from aiplc_core.modules.ladder import LadderBody, RungLinesOut
from aiplc_core.modules.runs.models import (
    FailureCategory,
    ProgramOrigin,
    RunLane,
    RunMode,
    RunStatus,
    SourceKind,
)
from aiplc_ladder import LadderModel
from aiplc_simulator.model import ScenarioStart

SCRIPTED = (
    "True: the scripted model stood in for a real one. Null: made by an agent before this was"
    " recorded (docs/specs/runs.md section 10b)."
)


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- programs -------------------------------------------------------------------------------


class ProgramCreate(_In):
    source_kind: Literal["st"] = "st"
    source: str = Field(min_length=1, description="Structured Text, at most 64 KiB of UTF-8.")
    label: str | None = Field(default=None, max_length=120)


class LadderProgramCreate(_In):
    source_kind: Literal["ladder"]
    ladder: LadderBody = Field(description="The server compiles it; its ST is never sent.")
    label: str | None = Field(default=None, max_length=120)


def _program_kind(body: object) -> str:
    """The kind of a program body. Clients from before B6 send none: that is an ST program."""
    if isinstance(body, dict):
        return str(cast(dict[str, object], body).get("source_kind", "st"))
    return str(getattr(body, "source_kind", "st"))


type AnyProgramCreate = Annotated[
    Annotated[ProgramCreate, Tag("st")] | Annotated[LadderProgramCreate, Tag("ladder")],
    Discriminator(_program_kind),
]


class ProgramVersionSummary(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    organization_id: uuid.UUID
    version: int
    label: str | None
    origin: ProgramOrigin = Field(description="Who wrote it.")
    scripted: bool | None = Field(description=SCRIPTED)
    source_kind: SourceKind = Field(description="What it was written in.")
    sha256: str
    size_bytes: int
    created_by_user_id: uuid.UUID | None
    created_at: datetime


class ProgramVersionOut(ProgramVersionSummary):
    source: str


class ProgramLadder(BaseModel):
    """A program for the ladder view (ladder.v1 section 5)."""

    program_id: uuid.UUID
    source_kind: SourceKind
    ladder: LadderModel | None = Field(description="Null for an ST program.")
    source: str
    source_map: list[RungLinesOut] | None = Field(
        description="The ST lines of each rung. Null for an ST program."
    )


class ProgramPage(BaseModel):
    items: list[ProgramVersionSummary]
    next_cursor: str | None


# --- program drafts (section 1a) ------------------------------------------------------------


class ProgramDraftPut(_In):
    source: str = Field(description="Structured Text, at most 64 KiB of UTF-8; may be empty.")
    base_program_id: uuid.UUID | None = Field(
        default=None, description="The version of this project the draft started from."
    )
    revision: int = Field(
        ge=0, description="The draft revision the client last saw; 0 when it has none."
    )


class ProgramDraftOut(BaseModel):
    project_id: uuid.UUID
    source: str
    sha256: str
    size_bytes: int
    base_program_id: uuid.UUID | None
    revision: int
    updated_at: datetime


class ProgramDraftEnvelope(BaseModel):
    draft: ProgramDraftOut | None


# --- runs -------------------------------------------------------------------------------------


class RunCreate(_In):
    program_id: uuid.UUID
    plant_id: str = Field(min_length=1, max_length=64)
    mode: Literal["manual"] = "manual"
    seed: int = Field(default=0, ge=0, le=2_147_483_647)


class AgentRunCreate(_In):
    mode: Literal["agent"]
    spec_version_id: uuid.UUID
    plant_id: str | None = Field(default=None, min_length=1, max_length=64)
    seed: int = Field(default=0, ge=0, le=2_147_483_647)


class RunOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    project_id: uuid.UUID
    spec_version_id: uuid.UUID | None = None
    verification_level: str = "reference_plant"
    program_id: uuid.UUID | None
    program_sha256: str | None
    plant_id: str
    plant_version: str
    mode: RunMode
    lane: RunLane = Field(description="`long`: a plant with real process times (section 12).")
    scripted: bool | None = Field(description=SCRIPTED)
    status: RunStatus
    failure_category: FailureCategory | None
    seed: int
    time_limit_seconds: int
    queue_position: int | None
    scenarios_total: int
    scenarios_done: int
    current_scenario: str | None
    estimated_seconds_left: int | None = Field(
        description="About how long a running manual run still needs. Null in every other case."
    )
    cancel_requested_at: datetime | None
    last_event_seq: int
    created_by_user_id: uuid.UUID | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class RunPage(BaseModel):
    items: list[RunOut]
    next_cursor: str | None


# --- report -----------------------------------------------------------------------------------


class ReportFailure(BaseModel):
    start_ms: int
    end_ms: int
    message: str


class ReportAssertion(BaseModel):
    id: str
    fixed: bool
    text: str
    expression: str
    status: Literal["passed", "failed"]
    checks: int
    failures: list[ReportFailure]


class ReportScenario(BaseModel):
    id: str
    description: str
    #: What differs from the plant's rest state when the scenario starts.
    initial: ScenarioStart
    faults: list[str]
    duration_ms: int
    outcome: Literal["passed", "failed", "not_run"]
    trace_sha256: str | None
    assertions: list[ReportAssertion]


class ReportProgram(BaseModel):
    id: uuid.UUID
    version: int
    sha256: str
    scripted: bool | None = Field(description=SCRIPTED)


class ReportPlant(BaseModel):
    id: str
    name: str
    version: str


class ReportSummary(BaseModel):
    scenarios_total: int
    scenarios_passed: int
    scenarios_not_run: int
    assertions_checked: int
    assertions_failed: int


class ReportCompile(BaseModel):
    ok: bool
    diagnostics: list[dict[str, Any]] = Field(description="As in `toolchain.v1`.")


class ReportError(BaseModel):
    message: str


class RunReport(BaseModel):
    run_id: uuid.UUID
    status: RunStatus
    failure_category: FailureCategory | None
    verification_level: Literal[
        "reference_plant", "specification", "benchmark_task", "composed_plant"
    ]
    verification_limit: str | None = None
    draft_label: Literal["Draft — requires engineer review"]
    scripted: bool | None = Field(description=SCRIPTED)
    program: ReportProgram | None
    plant: ReportPlant
    summary: ReportSummary
    compile: ReportCompile
    scenarios: list[ReportScenario]
    provenance: dict[str, Any] = Field(
        description="program_sha256, plant_version, seed, compiler, runtime, simulator_version,"
        " sandbox_image, worker_version, timing (docs/specs/runs.md section 6)."
    )
    error: ReportError | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


# --- usage ------------------------------------------------------------------------------------


class RunsUsage(BaseModel):
    day: date
    used_today: int
    daily_limit: int
    remaining_today: int
    active: int
    concurrent_limit: int
    long_active: int
    long_concurrent_limit: int
    resets_at: datetime


class UsageOut(BaseModel):
    runs: RunsUsage
    ai: dict[str, float]
