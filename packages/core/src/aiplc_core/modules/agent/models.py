"""Project conversations and versions cascade with projects. Rounds and log entries
cascade with runs. Program references are retained until their runs are deleted.
"""

import uuid
from typing import Any

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin


class Conversation(IdMixin, Base):
    __tablename__ = "spec_conversations"
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), unique=True
    )
    revision: Mapped[int] = mapped_column(default=0)
    draft: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # The reference plant whose I/O and interlocks are pinned into the draft (None: level 1).
    plant_id: Mapped[str | None] = mapped_column(String(64))


class Message(IdMixin, Base):
    __tablename__ = "spec_messages"
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("spec_conversations.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str]
    text: Mapped[str]
    suspicious: Mapped[bool]


class Snapshot(IdMixin, Base):
    __tablename__ = "io_specs"
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    organization_id: Mapped[uuid.UUID]
    spec: Mapped[dict[str, Any]] = mapped_column(JSONB)
    plant_id: Mapped[str | None] = mapped_column(String(64))
    suspicious: Mapped[bool]


class Round(IdMixin, Base):
    __tablename__ = "run_rounds"
    __table_args__ = (UniqueConstraint("run_id", "number"),)
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"))
    number: Mapped[int]
    program_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("program_versions.id", ondelete="NO ACTION")
    )
    explanation: Mapped[str]
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class LogEntry(IdMixin, Base):
    __tablename__ = "agent_log_entries"
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    entry: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # The run's first answer when no program version could hold it. Never returned by the API.
    answer: Mapped[str | None] = mapped_column(Text)
