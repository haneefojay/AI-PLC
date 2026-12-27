"""Staff assignments. platform_staff.user_id -> identity users.id ON DELETE CASCADE."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, utcnow


class PlatformStaff(Base):
    __tablename__ = "platform_staff"
    __table_args__ = (CheckConstraint("role IN ('support','administrator')", name="role"),)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(16))
    granted_at: Mapped[datetime] = mapped_column(default=utcnow)
    granted_by: Mapped[str] = mapped_column(String(256))
