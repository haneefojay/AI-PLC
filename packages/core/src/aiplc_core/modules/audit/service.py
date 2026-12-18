"""Audit events (docs/specs/auth.md §10), written in the same transaction as the change.

Each module defines its own event types as a ``StrEnum`` of ``<area>.<event>`` values (identity:
``auth.*``; organizations: ``org.*``). The stored value is the enum's value.
"""

from __future__ import annotations

import re
import uuid
from enum import StrEnum
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.http.request import RequestMeta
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
