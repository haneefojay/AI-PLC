"""Usage tables (ADR-0018): limit overrides and per-day counters.

Defaults come from settings; a row in ``usage_limits`` overrides one for an organisation or a
user. ``usage_counters`` counts consumption per subject, key and UTC day.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, TimestampMixin, utcnow


class UsageLimit(IdMixin, TimestampMixin, Base):
    __tablename__ = "usage_limits"
    __table_args__ = (
        Index("uq_usage_limits_subject_key", "scope", "subject_id", "key", unique=True),
        CheckConstraint("scope IN ('organization', 'user')", name="scope"),
        CheckConstraint("value >= 0", name="value_not_negative"),
    )

    scope: Mapped[str] = mapped_column(String(16))
    # An organisation id or a user id (by scope). No foreign key: limits outlive nothing else
    # and B12 account deletion removes them with the subject.
    subject_id: Mapped[uuid.UUID]
    key: Mapped[str] = mapped_column(String(64))
    value: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str | None] = mapped_column(String(200))


class UsageCounter(Base):
    __tablename__ = "usage_counters"
    __table_args__ = (CheckConstraint("count >= 0", name="count_not_negative"),)

    subject_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime | None]


class Budget(Base):
    """Single persisted switch and UTC monthly ceiling, in millionths of USD."""

    __tablename__ = "usage_budget"
    id: Mapped[int] = mapped_column(primary_key=True)
    limit_usd_micros: Mapped[int] = mapped_column(BigInteger)
    paused: Mapped[bool]


class Charge(IdMixin, Base):
    """Usage keeps subject identifiers without cascading deletes, like usage_limits."""

    __tablename__ = "usage_ledger"
    __table_args__ = (
        Index("ix_usage_month_user", "month", "user_id"),
        Index("ix_usage_benchmark", "benchmark_id", postgresql_where="benchmark_id IS NOT NULL"),
    )
    month: Mapped[date]
    organization_id: Mapped[uuid.UUID]
    user_id: Mapped[uuid.UUID]
    run_id: Mapped[uuid.UUID | None]
    conversation_id: Mapped[uuid.UUID | None]
    # The benchmark run it was spent on, which has its own ceiling (benchmark.md section 6).
    benchmark_id: Mapped[uuid.UUID | None]
    provider: Mapped[str]
    model: Mapped[str]
    reserved: Mapped[int] = mapped_column(BigInteger)
    cost: Mapped[int | None] = mapped_column(BigInteger)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
