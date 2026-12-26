"""Runs' tables (docs/specs/runs.md, ADR-0016).

Database triggers (migration ``0002``) back the rules the service follows:

- ``program_versions``, ``run_scenarios``, ``assertion_results``, ``run_events`` and
  ``run_traces`` are never updated.
- ``runs`` only moves along the allowed transitions; a finished run never changes; ``passed``
  needs every scenario stored as passed with its trace.

The foreign keys into ``organizations``, ``projects`` and ``users`` are database constraints
only. Agent runs pin io_specs.id with ON DELETE NO ACTION.
This module reads projects through the projects module's public interface.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, utcnow

#: ``agent_config["provider"]`` of a run made with the scripted model (runs.md section 10b).
SCRIPTED_PROVIDER = "fixture"


class ProgramOrigin(StrEnum):
    MANUAL = "manual"
    AGENT = "agent"


class SourceKind(StrEnum):
    """What a program was written in. A ladder is stored with the ST compiled from it."""

    ST = "st"
    LADDER = "ladder"


class RunMode(StrEnum):
    MANUAL = "manual"
    AGENT = "agent"


class VerificationLevel(StrEnum):
    """What the program was verified against (docs/specs/runs.md section 6)."""

    REFERENCE_PLANT = "reference_plant"
    SPECIFICATION = "specification"
    COMPOSED_PLANT = "composed_plant"
    BENCHMARK_TASK = "benchmark_task"


class RunLane(StrEnum):
    """Which workers take the run (docs/specs/runs.md section 12)."""

    STANDARD = "standard"
    LONG = "long"


#: These runs carry their own plant definition in ``plan["bench"]``.
OWN_PLANT = frozenset(
    {
        VerificationLevel.SPECIFICATION,
        VerificationLevel.BENCHMARK_TASK,
        VerificationLevel.COMPOSED_PLANT,
    }
)


class RunStatus(StrEnum):
    QUEUED = "queued"
    COMPILING = "compiling"
    SIMULATING = "simulating"
    EVALUATING = "evaluating"
    PASSED = "passed"
    FAILED = "failed"
    CANCELLED = "cancelled"
    TIMED_OUT = "timed_out"
    ERROR = "error"

    @property
    def terminal(self) -> bool:
        return self in TERMINAL

    @property
    def running(self) -> bool:
        return self in RUNNING


TERMINAL = frozenset(
    {RunStatus.PASSED, RunStatus.FAILED, RunStatus.CANCELLED, RunStatus.TIMED_OUT, RunStatus.ERROR}
)
RUNNING = frozenset({RunStatus.COMPILING, RunStatus.SIMULATING, RunStatus.EVALUATING})
ACTIVE = frozenset({RunStatus.QUEUED, *RUNNING})


class FailureCategory(StrEnum):
    COMPILE_ERROR = "compile_error"
    ASSERTIONS_FAILED = "assertions_failed"
    CANCELLED = "cancelled"
    TIME_LIMIT = "time_limit"
    SANDBOX_ERROR = "sandbox_error"
    RUNTIME_ERROR = "runtime_error"
    PLANT_NOT_POLLED = "plant_not_polled"
    TRACE_INVALID = "trace_invalid"
    WORKER_LOST = "worker_lost"
    WORKER_SHUTDOWN = "worker_shutdown"
    INTERNAL = "internal"
    PROVIDER_ERROR = "provider_error"
    AI_PAUSED = "ai_paused"
    BUDGET_EXHAUSTED = "budget_exhausted"
    NO_USABLE_PROGRAM = "no_usable_program"


#: The categories each terminal status allows (docs/specs/runs.md section 3).
CATEGORIES: dict[RunStatus, frozenset[FailureCategory]] = {
    RunStatus.PASSED: frozenset(),
    RunStatus.FAILED: frozenset({FailureCategory.COMPILE_ERROR, FailureCategory.ASSERTIONS_FAILED}),
    RunStatus.CANCELLED: frozenset({FailureCategory.CANCELLED}),
    RunStatus.TIMED_OUT: frozenset({FailureCategory.TIME_LIMIT}),
    RunStatus.ERROR: frozenset(
        {
            FailureCategory.SANDBOX_ERROR,
            FailureCategory.RUNTIME_ERROR,
            FailureCategory.PLANT_NOT_POLLED,
            FailureCategory.TRACE_INVALID,
            FailureCategory.WORKER_LOST,
            FailureCategory.WORKER_SHUTDOWN,
            FailureCategory.INTERNAL,
            FailureCategory.PROVIDER_ERROR,
            FailureCategory.AI_PAUSED,
            FailureCategory.BUDGET_EXHAUSTED,
            FailureCategory.NO_USABLE_PROGRAM,
        }
    ),
}

#: Allowed status changes; the migration's trigger holds the same table.
TRANSITIONS: dict[RunStatus, frozenset[RunStatus]] = {
    RunStatus.QUEUED: frozenset(
        {RunStatus.COMPILING, RunStatus.CANCELLED, RunStatus.TIMED_OUT, RunStatus.ERROR}
    ),
    RunStatus.COMPILING: frozenset(
        {
            RunStatus.SIMULATING,
            RunStatus.FAILED,  # only for compile_error
            RunStatus.CANCELLED,
            RunStatus.TIMED_OUT,
            RunStatus.ERROR,
        }
    ),
    RunStatus.SIMULATING: frozenset(
        {
            RunStatus.EVALUATING,
            RunStatus.FAILED,  # only for compile_error: the runtime could not build it
            RunStatus.CANCELLED,
            RunStatus.TIMED_OUT,
            RunStatus.ERROR,
        }
    ),
    RunStatus.EVALUATING: frozenset(
        {
            RunStatus.PASSED,
            RunStatus.FAILED,
            RunStatus.CANCELLED,
            RunStatus.TIMED_OUT,
            RunStatus.ERROR,
        }
    ),
    **{status: frozenset[RunStatus]() for status in TERMINAL},
}


def _check_in(column: str, values: type[StrEnum]) -> str:
    listed = ", ".join(f"'{member.value}'" for member in values)
    return f"{column} IN ({listed})"


class ProgramVersion(IdMixin, Base):
    __tablename__ = "program_versions"
    __table_args__ = (
        Index("uq_program_versions_project_version", "project_id", "version", unique=True),
        Index("ix_program_versions_org_project", "organization_id", "project_id", "id"),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("size_bytes BETWEEN 1 AND 65536", name="size"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),
        CheckConstraint(_check_in("origin", ProgramOrigin), name="origin"),
        CheckConstraint("origin = 'agent' OR scripted IS FALSE", name="scripted"),
        CheckConstraint(_check_in("source_kind", SourceKind), name="source_kind"),
        CheckConstraint(
            "(source_kind = 'ladder') = (ladder_model IS NOT NULL)"
            " AND (source_kind = 'ladder') = (ladder_source_map IS NOT NULL)",
            name="ladder_model",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    label: Mapped[str | None] = mapped_column(String(120))
    origin: Mapped[str] = mapped_column(String(16))
    #: Written by the scripted model; None: an agent wrote it before this was recorded (10b).
    scripted: Mapped[bool | None]
    sha256: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(Text)
    source_kind: Mapped[str] = mapped_column(
        String(16), default=SourceKind.ST.value, server_default=SourceKind.ST.value
    )
    ladder_model: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    ladder_source_map: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class ProgramDraft(IdMixin, Base):
    """The program a user is still editing in a project (docs/specs/runs.md section 1a).

    One per user and project, private to that user. Never run, approved or exported: only a
    saved ``ProgramVersion`` is. ``revision`` guards every write (compare-and-set).
    """

    __tablename__ = "program_drafts"
    __table_args__ = (
        Index("uq_program_drafts_user_project", "user_id", "project_id", unique=True),
        Index("ix_program_drafts_org_user", "organization_id", "user_id"),
        CheckConstraint("revision >= 1", name="revision_positive"),
        CheckConstraint("size_bytes BETWEEN 0 AND 65536", name="size"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    base_program_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("program_versions.id", ondelete="SET NULL")
    )
    revision: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class Run(IdMixin, Base):
    __tablename__ = "runs"
    __table_args__ = (
        Index("ix_runs_org_project", "organization_id", "project_id", "id"),
        Index("ix_runs_program", "program_id"),
        Index("ix_runs_user_status", "created_by_user_id", "status"),
        Index(
            "ix_runs_active",
            "status",
            "id",
            postgresql_where="status IN ('queued', 'compiling', 'simulating', 'evaluating')",
        ),
        Index("ix_runs_benchmark", "benchmark_id", postgresql_where="benchmark_id IS NOT NULL"),
        CheckConstraint(_check_in("status", RunStatus), name="status"),
        CheckConstraint(_check_in("mode", RunMode), name="mode"),
        CheckConstraint(_check_in("lane", RunLane), name="lane"),
        CheckConstraint("lane = 'standard' OR mode = 'manual'", name="long_is_manual"),
        CheckConstraint(
            "(mode='manual' AND spec_version_id IS NULL AND program_id IS NOT NULL "
            "AND program_sha256 IS NOT NULL) OR (mode='agent' AND spec_version_id IS NOT NULL)",
            name="inputs",
        ),
        # COALESCE: a NULL category must not slip through ``IN (...)`` as "unknown".
        CheckConstraint(
            "COALESCE((status IN ('queued', 'compiling', 'simulating', 'evaluating', 'passed')"
            " AND failure_category IS NULL)"
            " OR (status = 'failed' AND failure_category IN ('compile_error', 'assertions_failed'))"
            " OR (status = 'cancelled' AND failure_category = 'cancelled')"
            " OR (status = 'timed_out' AND failure_category = 'time_limit')"
            " OR (status = 'error' AND failure_category IN ('sandbox_error', 'runtime_error',"
            " 'plant_not_polled', 'trace_invalid', 'worker_lost', 'worker_shutdown', 'internal',"
            " 'provider_error', 'ai_paused', 'budget_exhausted', 'no_usable_program')),"
            " false)",
            name="failure_category",
        ),
        CheckConstraint("seed BETWEEN 0 AND 2147483647", name="seed"),
        CheckConstraint("time_limit_seconds > 0", name="time_limit"),
        CheckConstraint("scenarios_done BETWEEN 0 AND scenarios_total", name="scenarios_done"),
        CheckConstraint("last_event_seq >= 0", name="last_event_seq"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    spec_version_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("io_specs.id", ondelete="NO ACTION")
    )
    verification_level: Mapped[str] = mapped_column(String(32), server_default="reference_plant")
    program_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("program_versions.id", ondelete="CASCADE")
    )
    program_sha256: Mapped[str | None] = mapped_column(String(64))
    plant_id: Mapped[str] = mapped_column(String(64))
    plant_version: Mapped[str] = mapped_column(String(80))
    mode: Mapped[str] = mapped_column(String(16))
    lane: Mapped[str] = mapped_column(String(16), server_default=RunLane.STANDARD.value)
    status: Mapped[str] = mapped_column(String(16))
    failure_category: Mapped[str | None] = mapped_column(String(32))
    error_message: Mapped[str | None] = mapped_column(String(500))
    seed: Mapped[int] = mapped_column(Integer)
    time_limit_seconds: Mapped[int] = mapped_column(Integer)
    scenarios_total: Mapped[int] = mapped_column(Integer)
    scenarios_done: Mapped[int] = mapped_column(Integer, default=0)
    current_scenario: Mapped[str | None] = mapped_column(String(64))
    scenario_started_at: Mapped[datetime | None]
    cancel_requested_at: Mapped[datetime | None]
    last_event_seq: Mapped[int] = mapped_column(BigInteger, default=0)
    worker_id: Mapped[str | None] = mapped_column(String(128))
    attempt: Mapped[int] = mapped_column(Integer, default=0)
    heartbeat_at: Mapped[datetime | None]
    # The plant's name and its scenarios at creation (id, description, faults, duration_ms), in
    # run order: what the report lists even if the plant changes later.
    plan: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # The model settings an agent run was created with (section 10a). Never returned by the API.
    agent_config: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    # The benchmark run this belongs to (section 11); None for every member's run.
    benchmark_id: Mapped[uuid.UUID | None]
    # Written at creation (program, plant, seed) and completed by the worker.
    provenance: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # ``{"ok": bool, "diagnostics": [...]}`` once the program was compiled.
    compile_result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    # When the run's message was last put on the run stream (the sweep re-enqueues old ones).
    enqueued_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    started_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]

    @property
    def scripted(self) -> bool | None:
        """Made with the scripted model, by the settings pinned at creation. None: not recorded."""
        if self.mode != RunMode.AGENT:
            return False
        if not self.agent_config:
            return None
        return self.agent_config.get("provider") == SCRIPTED_PROVIDER


class RunScenario(IdMixin, Base):
    __tablename__ = "run_scenarios"
    __table_args__ = (
        Index("uq_run_scenarios_run_scenario", "run_id", "scenario_id", unique=True),
        CheckConstraint("outcome IN ('passed', 'failed')", name="outcome"),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"))
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer)
    scenario_id: Mapped[str] = mapped_column(String(64))
    description: Mapped[str] = mapped_column(Text)
    faults: Mapped[list[str]] = mapped_column(JSONB)
    outcome: Mapped[str] = mapped_column(String(16))
    trace_sha256: Mapped[str] = mapped_column(String(64))
    assertions_checked: Mapped[int] = mapped_column(Integer)
    assertions_failed: Mapped[int] = mapped_column(Integer)
    duration_ms: Mapped[int] = mapped_column(Integer)


class AssertionResultRow(IdMixin, Base):
    __tablename__ = "assertion_results"
    __table_args__ = (
        Index(
            "uq_assertion_results_scenario_assertion",
            "run_scenario_id",
            "assertion_id",
            unique=True,
        ),
        Index("ix_assertion_results_run", "run_id"),
        CheckConstraint("status IN ('passed', 'failed')", name="status"),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"))
    run_scenario_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("run_scenarios.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer)
    assertion_id: Mapped[str] = mapped_column(String(64))
    fixed: Mapped[bool] = mapped_column(Boolean)
    text: Mapped[str] = mapped_column(Text)
    expression: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16))
    checks: Mapped[int] = mapped_column(Integer)
    failures: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)


class RunEvent(Base):
    __tablename__ = "run_events"
    __table_args__ = (CheckConstraint("seq >= 1", name="seq_positive"),)

    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True
    )
    seq: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    type: Mapped[str] = mapped_column(String(32))
    ts: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    # The event's own fields (everything but ``type``, ``seq`` and ``ts``).
    data: Mapped[dict[str, Any]] = mapped_column(JSONB)


class RunInternalValues(Base):
    """A ladder's internal values in one scenario (ADR-0019). Display only: no verdict reads it."""

    __tablename__ = "run_internal_values"
    __table_args__ = (
        ForeignKeyConstraint(
            ["run_id", "scenario_id"],
            ["run_scenarios.run_id", "run_scenarios.scenario_id"],
            ondelete="CASCADE",
            name="fk_run_internal_values_run_scenario",
        ),
        CheckConstraint("size_bytes > 0 AND compressed_bytes > 0", name="sizes"),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True
    )
    scenario_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    size_bytes: Mapped[int] = mapped_column(Integer)
    compressed_bytes: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class RunTrace(Base):
    __tablename__ = "run_traces"
    __table_args__ = (
        ForeignKeyConstraint(
            ["run_id", "scenario_id"],
            ["run_scenarios.run_id", "run_scenarios.scenario_id"],
            ondelete="CASCADE",
            name="fk_run_traces_run_scenario",
        ),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),
        CheckConstraint("size_bytes > 0 AND compressed_bytes > 0", name="sizes"),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True
    )
    scenario_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    sha256: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    compressed_bytes: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class RunIntake(Base):
    __tablename__ = "run_intake"
    id: Mapped[int] = mapped_column(primary_key=True)
    paused: Mapped[bool]
