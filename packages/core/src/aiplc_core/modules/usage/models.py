"""Usage tables (ADR-0018): limit overrides and per-day counters.

Defaults come from settings; a row in ``usage_limits`` overrides one for an organisation or a
user. ``usage_counters`` counts consumption per subject, key and UTC day.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, TimestampMixin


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
