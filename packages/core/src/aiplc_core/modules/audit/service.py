"""Audit events (docs/specs/auth.md §10), written in the same transaction as the change.

Each module defines its own event types as a ``StrEnum`` of ``<area>.<event>`` values (identity:
``auth.*``; organizations: ``org.*``). The stored value is the enum's value.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterable
from enum import StrEnum
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.modules.audit.models import AuditEvent

# ``<area>.<event>``: lower-case words joined by dots (``auth.sign_in.failed``).
EVENT_TYPE = re.compile(r"[a-z_]+(\.[a-z_]+)+")


def record(
    db: AsyncSession,
    event_type: StrEnum,
    meta: RequestMeta,
    *,
    actor_user_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    subject_user_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    if EVENT_TYPE.fullmatch(event_type.value) is None:
        raise ValueError(f"audit event types are <area>.<event>, not {event_type.value!r}")
    db.add(
        AuditEvent(
            event_type=event_type.value,
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            subject_user_id=subject_user_id,
            ip_address=meta.ip_address,
            user_agent=meta.short_user_agent,
            details=details or {},
        )
    )


async def organization_events(
    db: AsyncSession,
    organization_id: uuid.UUID,
    event_types: Iterable[StrEnum],
    *,
    where: dict[str, str] | None = None,
    limit: int,
    cursor: str | None = None,
) -> Page[AuditEvent]:
    """One organisation's events of the given types, newest first. ``where`` matches details."""
    query = (
        select(AuditEvent)
        .where(AuditEvent.organization_id == organization_id)
        .where(AuditEvent.event_type.in_([event.value for event in event_types]))
    )
    if where:
        query = query.where(AuditEvent.details.contains(where))
    after = decode_cursor(cursor)
    if after is not None:
        query = query.where(AuditEvent.id < after)
    rows = list(await db.scalars(query.order_by(AuditEvent.id.desc()).limit(limit + 1)))
    items = rows[:limit]
    return Page(items, encode_cursor(items[-1].id) if len(rows) > limit else None)
