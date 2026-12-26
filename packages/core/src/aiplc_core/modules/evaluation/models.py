"""The benchmark's tables (docs/specs/benchmark.md).

Database triggers (migration ``0009``) back two rules: ``benchmark_tasks`` and
``benchmark_summaries`` are never updated, and the pinned settings of a benchmark run never change.
A task set therefore means the same thing for good, and a published summary stays what it was.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, utcnow


class BenchmarkStatus(StrEnum):
    RUNNING = "running"
    INTERRUPTED = "interrupted"
    FINISHED = "finished"


class RepeatStatus(StrEnum):
    OPEN = "open"
    SCORED = "scored"
    DROPPED = "dropped"


class BenchmarkTask(IdMixin, Base):
    """A task as it was when a benchmark first used its set."""

    __tablename__ = "benchmark_tasks"
    __table_args__ = (UniqueConstraint("task_set", "task_id"),)

    task_set: Mapped[str] = mapped_column(String(16))
    task_id: Mapped[str] = mapped_column(String(64))
    sha256: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(80))
    level: Mapped[int] = mapped_column(Integer)
    plant: Mapped[str] = mapped_column(String(64))
    #: The specification as the model gets it, and both plant documents.
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class BenchmarkRun(IdMixin, Base):
    __tablename__ = "benchmark_runs"
    __table_args__ = (
        CheckConstraint("status IN ('running', 'interrupted', 'finished')", name="status"),
        Index(
            "ix_benchmark_configuration",
            "task_set_sha256",
            text("(pins ->> 'provider')"),
            text("(pins ->> 'model')"),
        ),
        CheckConstraint("repeats BETWEEN 1 AND 20", name="repeats"),
    )

    status: Mapped[str] = mapped_column(String(16))
    #: Why it stopped before the end, in words for the operator.
    stopped: Mapped[str | None] = mapped_column(String(300))
    task_set: Mapped[str] = mapped_column(String(16))
    task_set_sha256: Mapped[str] = mapped_column(String(80))
    repeats: Mapped[int] = mapped_column(Integer)
    seed: Mapped[int] = mapped_column(Integer)
    #: Provider, model, prices, limits (``AgentConfig``) without the spending limit, and the hashes
    #: of both prompts. Written once.
    pins: Mapped[dict[str, Any]] = mapped_column(JSONB)
    limit_usd_micros: Mapped[int | None] = mapped_column(BigInteger)
    #: Compiler, runtime, simulator and sandbox versions, from the first run that was judged.
    environment: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    finished_at: Mapped[datetime | None]


class BenchmarkResult(IdMixin, Base):
    """One repeat of one task: the agent run, the baseline's answer and the four stages."""

    __tablename__ = "benchmark_results"
    __table_args__ = (
        UniqueConstraint("benchmark_id", "task_id", "repeat"),
        Index("ix_benchmark_repeat", "benchmark_id", "repeat", "task_id"),
        CheckConstraint("status IN ('open', 'scored', 'dropped')", name="status"),
        CheckConstraint(
            "(status = 'scored') = (stages IS NOT NULL)"
            " AND (status = 'dropped') = (dropped_reason IS NOT NULL)",
            name="outcome",
        ),
    )

    benchmark_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("benchmark_runs.id", ondelete="CASCADE")
    )
    task_id: Mapped[str] = mapped_column(String(64))
    repeat: Mapped[int] = mapped_column(Integer)
    position: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))
    dropped_reason: Mapped[str | None] = mapped_column(String(64))
    spec_id: Mapped[uuid.UUID | None]
    #: Database constraints only: the runs belong to the runs module.
    agent_run_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("runs.id", ondelete="SET NULL")
    )
    #: The plain ST answer: program, or the reason there is none, with its tokens and cost.
    baseline: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    #: ``<part>:<program id>`` → the ids of the runs that judged it, in order.
    runs: Mapped[dict[str, list[str]]] = mapped_column(JSONB, default=dict)
    stages: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    #: Rounds, calls, tokens, cost and time of the agent run.
    agent: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), default=utcnow, onupdate=utcnow
    )


class BenchmarkSummary(IdMixin, Base):
    """A published summary (``benchmark.v1``). Never changed."""

    __tablename__ = "benchmark_summaries"

    benchmark_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("benchmark_runs.id", ondelete="RESTRICT"), unique=True
    )
    summary: Mapped[dict[str, Any]] = mapped_column(JSONB)
    published_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
