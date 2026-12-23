"""Request and response bodies of ``deploy.v1`` (docs/specs/deploy-protocol.md section 9)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from aiplc_core.modules.deployments.models import DeploymentFailure, DeploymentStatus, StopReason


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Person(BaseModel):
    """Both values are null after the account was deleted."""

    user_id: uuid.UUID | None
    display_name: str | None


class SiteOut(BaseModel):
    site_id: str | None = Field(description="Null when this instance is not at a rig.")
    on_site: bool = Field(description="Whether this request comes from the site's machine.")
    target_id: uuid.UUID | None


class TargetIn(_In):
    profile: dict[str, Any] = Field(
        description="A target profile (`schemas/target-profile.schema.json`)."
    )


class TargetOut(BaseModel):
    id: uuid.UUID
    site_id: str
    version: int
    profile: dict[str, Any]
    profile_sha256: str
    blank_values: list[str] = Field(description="Values the circuit has not fixed yet.")
    created_at: datetime
    changed_by: Person


class TargetPage(BaseModel):
    items: list[TargetOut]
    next_cursor: str | None


class TargetStatusOut(BaseModel):
    checked_at: datetime | None
    stale: bool = Field(description="True after 20 seconds without news from the site worker.")
    runtime: Literal["running", "stopped", "fault", "unreachable"] | None
    program: Literal["deployed", "cleared", "other", "unknown"]
    board: Literal["ok", "no_signal", "unknown"]
    runtime_version: str | None
    board_type: str


class DeploymentCreate(_In):
    run_id: uuid.UUID
    target_id: uuid.UUID


class DeploymentOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    target_id: uuid.UUID
    target_name: str
    target_version: int
    board_type: str
    program_id: uuid.UUID
    program_name: str
    program_version: int
    program_sha256: str
    run_id: uuid.UUID
    status: DeploymentStatus
    failure: DeploymentFailure | None
    stop_reason: StopReason | None
    stop_state: Literal["requested", "unconfirmed"] | None
    cleared: bool = Field(description="False while the runtime may still hold the program.")
    replaces: uuid.UUID | None
    requested_by: Person
    requested_at: datetime
    expires_at: datetime
    approved_by: Person | None
    approved_at: datetime | None
    same_person: bool | None = Field(
        description="Whether requester and approver were one person. Null before the approval."
    )
    stopped_by: Person | None
    stop_requested_at: datetime | None
    started_at: datetime | None
    ended_at: datetime | None


class DeploymentPage(BaseModel):
    items: list[DeploymentOut]
    next_cursor: str | None


class AuditEntry(BaseModel):
    id: uuid.UUID
    occurred_at: datetime
    type: str
    actor: Person | None = Field(description="Null for what the system did.")
    details: dict[str, Any]


class AuditPage(BaseModel):
    items: list[AuditEntry]
    next_cursor: str | None


class DeploymentDetail(DeploymentOut):
    history: list[AuditEntry] = Field(description="Oldest first.")


class ApprovalReview(BaseModel):
    """Everything the approval covers."""

    deployment: DeploymentOut
    profile: dict[str, Any]
    replaces: DeploymentOut | None = Field(description="The program that will be stopped.")
    same_person: bool
    token: str
    expires_at: datetime


class ApproveIn(_In):
    token: str = Field(min_length=1, max_length=128)
    program_name: str = Field(max_length=128)
    program_version: int = Field(ge=1)
    at_rig: Literal[True]
