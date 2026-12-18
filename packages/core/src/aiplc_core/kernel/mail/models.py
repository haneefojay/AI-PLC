"""The kernel's own table: one row per sent email (``email_deliveries``)."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import String, func
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, utcnow


class EmailDelivery(IdMixin, Base):
    """One row per sent email, keyed by its send key, so a redelivered job never sends twice."""

    __tablename__ = "email_deliveries"

    send_key: Mapped[str] = mapped_column(String(200), unique=True)
    template: Mapped[str] = mapped_column(String(64))
    user_id: Mapped[uuid.UUID | None]
    sent_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
