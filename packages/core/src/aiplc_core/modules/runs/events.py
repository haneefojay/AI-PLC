"""Run events (docs/specs/run-events.md): stored first, then published.

Every event is a ``run_events`` row whose ``seq`` comes from the run's ``last_event_seq`` (the
same ``UPDATE`` increments it, so sequence numbers are gap-free and ordered). Only once the
transaction has committed are the events published on the run's Redis channel. A subscriber
that replays stored events and then follows the channel therefore never misses one.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from typing import Any

from redis.asyncio import Redis
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules.runs.models import ACTIVE, Run, RunEvent

log = get_logger("aiplc.runs.events")


class EventType(StrEnum):
    STAGE_CHANGED = "stage_changed"
    LOG = "log"
    SCENARIO_STARTED = "scenario_started"
    IO_SAMPLE = "io_sample"
    INTERNAL_SAMPLE = "internal_sample"
    ASSERTION_RESULT = "assertion_result"
    SCENARIO_FINISHED = "scenario_finished"
    COMPLETED = "completed"
    ROUND_STARTED = "round_started"
    TOOL_CALL = "tool_call"
    TOOL_RESULT = "tool_result"
    PROGRAM_UPDATED = "program_updated"


def channel(run_id: uuid.UUID) -> str:
    return f"run:{run_id}:events"


def iso(ts: datetime) -> str:
    return ts.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def envelope(event: RunEvent) -> dict[str, Any]:
    return {"type": event.type, "seq": event.seq, "ts": iso(event.ts), **event.data}


@dataclass
class Outbox:
    """Events written in the current transaction, to publish once it commits."""

    events: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])
    run_ids: list[uuid.UUID] = field(default_factory=list[uuid.UUID])

    def add(self, run_id: uuid.UUID, event: RunEvent) -> None:
        self.events.append(envelope(event))
        self.run_ids.append(run_id)

    async def publish(self, redis: Redis) -> None:
        events, run_ids = self.events, self.run_ids
        self.events, self.run_ids = [], []
        for run_id, event in zip(run_ids, events, strict=True):
            try:
                await redis.publish(channel(run_id), json.dumps(event, separators=(",", ":")))  # pyright: ignore[reportUnknownMemberType]
            except Exception as exc:  # stored already: a reconnecting client replays it
                log.warning(
                    "run_events.publish_failed", run_id=str(run_id), error=type(exc).__name__
                )


def stage(
    run_id: uuid.UUID, seq: int, type_: EventType, data: dict[str, Any], ts: datetime
) -> RunEvent:
    return RunEvent(run_id=run_id, seq=seq, type=type_.value, ts=ts, data=data)


async def append(
    db: AsyncSession,
    outbox: Outbox,
    run_id: uuid.UUID,
    events: Iterable[tuple[EventType, dict[str, Any]]],
) -> bool:
    """Append events to an unfinished run. False (and nothing written) if it has finished."""
    items = list(events)
    if not items:
        return True
    last = await db.scalar(
        update(Run)
        .where(Run.id == run_id)
        .where(Run.status.in_([status.value for status in ACTIVE]))
        .values(last_event_seq=Run.last_event_seq + len(items))
        .returning(Run.last_event_seq)
    )
    if last is None:
        return False
    write(db, outbox, run_id, last - len(items) + 1, items)
    return True


def write(
    db: AsyncSession,
    outbox: Outbox,
    run_id: uuid.UUID,
    first_seq: int,
    events: Iterable[tuple[EventType, dict[str, Any]]],
) -> None:
    """Insert events whose sequence numbers the caller already reserved on the run row."""
    now = utcnow()
    for offset, (type_, data) in enumerate(events):
        event = stage(run_id, first_seq + offset, type_, data, now)
        db.add(event)
        outbox.add(run_id, event)


async def stored_after(
    db: AsyncSession, run_id: uuid.UUID, after_seq: int, *, limit: int = 500
) -> list[dict[str, Any]]:
    rows = await db.scalars(
        select(RunEvent)
        .where(RunEvent.run_id == run_id)
        .where(RunEvent.seq > after_seq)
        .order_by(RunEvent.seq)
        .limit(limit)
    )
    return [envelope(row) for row in rows]
