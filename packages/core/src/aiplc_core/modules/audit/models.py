"""The table the audit module owns: ``audit_events``.

Foreign keys to other modules' tables: none. User and organisation ids are plain columns, so the
trail outlives the records it describes. The append-only trigger is created in revision 0001.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Index, String, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, utcnow


class AuditEvent(IdMixin, Base):
    """Append-only security and membership events (a trigger rejects UPDATE and DELETE).

    User and organisation ids are plain columns, not foreign keys, so the trail outlives the
    records it describes.
    """

    __tablename__ = "audit_events"
    __table_args__ = (
        Index("ix_audit_events_org_time", "organization_id", "occurred_at"),
        Index("ix_audit_events_actor_time", "actor_user_id", "occurred_at"),
    )

    occurred_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    event_type: Mapped[str] = mapped_column(String(64))
    actor_user_id: Mapped[uuid.UUID | None]
    organization_id: Mapped[uuid.UUID | None]
    subject_user_id: Mapped[uuid.UUID | None]
    ip_address: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(256))
    details: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
