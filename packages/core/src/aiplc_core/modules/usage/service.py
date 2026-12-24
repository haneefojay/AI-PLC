"""Quotas (ADR-0018, docs/specs/runs.md section 5).

``limit_for`` reads a limit when it is checked: the user's override, else the organisation's,
else the default from settings. ``consume`` counts one use for today in the caller's
transaction, atomically, and refuses past the limit, so two concurrent requests cannot both
take the last unit. A refused request is not counted.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.ids import uuid7
from aiplc_core.modules.usage.models import UsageCounter, UsageLimit


class UsageKey(StrEnum):
    RUNS_CONCURRENT = "runs.concurrent"
    RUNS_DAILY = "runs.daily"
    LONG_RUNS_CONCURRENT = "runs.long_concurrent"


class LimitScope(StrEnum):
    USER = "user"
    ORGANIZATION = "organization"


def utc_day(now: datetime | None = None) -> date:
    return (now or utcnow()).astimezone(UTC).date()


def next_reset(day: date) -> datetime:
    return datetime.combine(day + timedelta(days=1), time(0), tzinfo=UTC)


@dataclass(frozen=True)
class Consumed:
    """The outcome of ``consume``: whether the unit was taken, and the count after it."""

    ok: bool
    used: int
    limit: int
    day: date


class UsageService:
    def __init__(self, defaults: dict[UsageKey, int]) -> None:
        self._defaults = dict(defaults)

    async def limit_for(
        self,
        db: AsyncSession,
        key: UsageKey,
        *,
        user_id: uuid.UUID,
        organization_id: uuid.UUID | None,
    ) -> int:
        rows = (
            await db.execute(
                select(UsageLimit.scope, UsageLimit.value)
                .where(UsageLimit.key == key.value)
                .where(
                    ((UsageLimit.scope == "user") & (UsageLimit.subject_id == user_id))
                    | (
                        (UsageLimit.scope == "organization")
                        & (UsageLimit.subject_id == organization_id)
                    )
                )
            )
        ).all()
        by_scope = {scope: value for scope, value in rows}
        if "user" in by_scope:
            return by_scope["user"]
        if "organization" in by_scope:
            return by_scope["organization"]
        return self._defaults[key]

    async def set_limit(
        self,
        db: AsyncSession,
        key: UsageKey,
        *,
        scope: LimitScope,
        subject_id: uuid.UUID,
        value: int,
        reason: str,
    ) -> None:
        """Set an override for a user or an organisation (replaces an existing one)."""
        if value < 0:
            raise ValueError("a limit cannot be negative")
        now = utcnow()
        stmt = insert(UsageLimit).values(
            id=uuid7(),
            scope=scope.value,
            subject_id=subject_id,
            key=key.value,
            value=value,
            reason=reason,
            created_at=now,
            updated_at=now,
        )
        await db.execute(
            stmt.on_conflict_do_update(
                index_elements=["scope", "subject_id", "key"],
                set_={"value": value, "reason": reason, "updated_at": now},
            )
        )

    async def used(
        self, db: AsyncSession, key: UsageKey, *, subject_id: uuid.UUID, day: date
    ) -> int:
        count = await db.scalar(
            select(UsageCounter.count)
            .where(UsageCounter.subject_id == subject_id)
            .where(UsageCounter.key == key.value)
            .where(UsageCounter.day == day)
        )
        return count or 0

    async def consume(
        self,
        db: AsyncSession,
        key: UsageKey,
        *,
        subject_id: uuid.UUID,
        limit: int,
        day: date | None = None,
    ) -> Consumed:
        """Count one use today unless that would pass ``limit``."""
        day = day or utc_day()
        if limit <= 0:
            return Consumed(
                False, await self.used(db, key, subject_id=subject_id, day=day), limit, day
            )
        now = utcnow()
        stmt = insert(UsageCounter).values(
            subject_id=subject_id, key=key.value, day=day, count=1, updated_at=now
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=["subject_id", "key", "day"],
            set_={"count": UsageCounter.count + 1, "updated_at": now},
            where=UsageCounter.count < limit,
        ).returning(UsageCounter.count)
        count = await db.scalar(stmt)
        if count is None:
            return Consumed(
                False, await self.used(db, key, subject_id=subject_id, day=day), limit, day
            )
        return Consumed(True, count, limit, day)
