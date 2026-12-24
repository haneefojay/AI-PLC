"""Deployments' tables (docs/specs/deploy-protocol.md, ADR-0021).

Database triggers (migration ``0014``) back the rules the service follows:

- a deployment is created only for a run that passed, with that run's program and hash;
- it moves only along the allowed transitions, and a final one never changes;
- what was requested and what was approved never change, and nothing runs without an approval;
- ``target_versions`` are never updated.

Two unique indexes keep a target to one deployment on its way and one running. The foreign keys
into other modules' tables are database constraints only.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, utcnow


class DeploymentStatus(StrEnum):
    REQUESTED = "requested"
    APPROVED = "approved"
    DEPLOYING = "deploying"
    RUNNING = "running"
    FAILED = "failed"
    STOPPED = "stopped"
    EXPIRED = "expired"


FINAL = frozenset({DeploymentStatus.FAILED, DeploymentStatus.STOPPED, DeploymentStatus.EXPIRED})


class DeploymentFailure(StrEnum):
    APPROVAL_OUTDATED = "approval_outdated"
    RUNTIME_UNREACHABLE = "runtime_unreachable"
    STOP_FAILED = "stop_failed"
    COMPILE_FAILED = "compile_failed"
    PROGRAM_CHANGED = "program_changed"
    TOOLCHAIN_CHANGED = "toolchain_changed"
    BUILD_FAILED = "build_failed"
    START_FAILED = "start_failed"
    WORKER_LOST = "worker_lost"
    INTERNAL = "internal"


class StopReason(StrEnum):
    MEMBER = "member"
    WITHDRAWN = "withdrawn"
    REPLACED = "replaced"


def _check_in(column: str, values: type[StrEnum]) -> str:
    listed = ", ".join(f"'{member.value}'" for member in values)
    return f"{column} IN ({listed})"


class Target(IdMixin, Base):
    """The controller of one site: a PLC runtime and its I/O board."""

    __tablename__ = "targets"
    __table_args__ = (
        UniqueConstraint("site_id"),
        CheckConstraint("current_version >= 1", name="version_positive"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    site_id: Mapped[str] = mapped_column(String(48))
    current_version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class TargetVersion(IdMixin, Base):
    """One version of a target's profile. Never updated."""

    __tablename__ = "target_versions"
    __table_args__ = (
        UniqueConstraint("target_id", "version"),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("profile_sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),
    )

    target_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("targets.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    profile: Mapped[dict[str, Any]] = mapped_column(JSONB)
    profile_sha256: Mapped[str] = mapped_column(String(64))
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class TargetState(Base):
    """What the site worker last read from the runtime (section 5)."""

    __tablename__ = "target_states"
    __table_args__ = (
        CheckConstraint(
            "runtime IN ('running', 'stopped', 'fault', 'unreachable')", name="runtime"
        ),
        CheckConstraint("program IN ('deployed', 'cleared', 'other', 'unknown')", name="program"),
        CheckConstraint("board IN ('ok', 'no_signal', 'unknown')", name="board"),
    )

    target_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("targets.id", ondelete="CASCADE"), primary_key=True
    )
    checked_at: Mapped[datetime]
    runtime: Mapped[str] = mapped_column(String(16))
    program: Mapped[str] = mapped_column(String(16))
    board: Mapped[str] = mapped_column(String(16))
    runtime_version: Mapped[str | None] = mapped_column(String(64))


class Deployment(IdMixin, Base):
    __tablename__ = "deployments"
    __table_args__ = (
        Index("ix_deployments_org_project", "organization_id", "project_id", "id"),
        Index("ix_deployments_target", "target_id", "id"),
        Index(
            "uq_deployments_target_on_its_way",
            "target_id",
            unique=True,
            postgresql_where=text("status IN ('approved', 'deploying')"),
        ),
        Index(
            "uq_deployments_target_running",
            "target_id",
            unique=True,
            postgresql_where=text("status = 'running'"),
        ),
        CheckConstraint(_check_in("status", DeploymentStatus), name="status"),
        # COALESCE: a NULL must not slip through ``IN (...)`` as "unknown".
        CheckConstraint(
            "(status = 'failed') = (failure IS NOT NULL)"
            f" AND COALESCE({_check_in('failure', DeploymentFailure)}, true)",
            name="failure",
        ),
        CheckConstraint(
            "(status = 'stopped') = (stop_reason IS NOT NULL)"
            f" AND COALESCE({_check_in('stop_reason', StopReason)}, true)",
            name="stop_reason",
        ),
        CheckConstraint(
            "(approved_at IS NULL) = (same_person IS NULL)"
            " AND (status NOT IN ('approved', 'deploying', 'running', 'failed')"
            " OR approved_at IS NOT NULL)",
            name="approved",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id"))
    target_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("targets.id"))
    target_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("target_versions.id"))
    program_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("program_versions.id"))
    program_name: Mapped[str] = mapped_column(String(128))
    program_version: Mapped[int] = mapped_column(Integer)
    program_sha256: Mapped[str] = mapped_column(String(64))
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id"))

    status: Mapped[str] = mapped_column(String(16))
    failure: Mapped[str | None] = mapped_column(String(32))
    stop_reason: Mapped[str | None] = mapped_column(String(16))
    #: The runtime may hold this program. False again once it was cleared or overwritten.
    on_runtime: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))

    requested_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    requested_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    expires_at: Mapped[datetime]
    #: Requester and approver are kept apart, so a rule that they differ needs no new data.
    approved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    approved_at: Mapped[datetime | None]
    same_person: Mapped[bool | None]
    replaces_deployment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("deployments.id"))
    started_at: Mapped[datetime | None]
    stop_requested_at: Mapped[datetime | None]
    stopped_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    ended_at: Mapped[datetime | None]


class DeploymentApproval(Base):
    """The one valid approval token of a deployment (section 4). Deleted when it is used."""

    __tablename__ = "deployment_approvals"

    deployment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("deployments.id", ondelete="CASCADE"), primary_key=True
    )
    token_sha256: Mapped[bytes] = mapped_column(LargeBinary(32))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"))
    replaces_deployment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("deployments.id", ondelete="CASCADE")
    )
    expires_at: Mapped[datetime]
