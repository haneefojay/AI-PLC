"""Response models of ``export.v1``."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field

from aiplc_ladder.export import RefusalCode


class ExportFormat(StrEnum):
    ST = "st"
    PLCOPEN_XML = "plcopen-xml"


class ExportReason(BaseModel):
    """Why a program has no export in a format."""

    code: RefusalCode
    message: str
    line: int | None = Field(description="The line of the program's source, when there is one.")


class ExportFormatOut(BaseModel):
    format: ExportFormat
    filename: str
    available: bool
    reasons: list[ExportReason] = Field(description="Empty when the format is available.")


class ExportVerification(BaseModel):
    """What the exported file says was verified (``export.md`` section 2)."""

    status: Literal["passed", "failed", "not_verified"]
    summary: str
    run_id: uuid.UUID | None = None
    verification_level: str | None = None
    plant_name: str | None = None
    scenarios_passed: int | None = None
    scenarios_total: int | None = None
    assertions_failed: int | None = None
    finished_at: datetime | None = None


class ProgramExports(BaseModel):
    program_id: uuid.UUID
    version: int
    written_as: Literal["st", "ladder"] = Field(
        description="Both kinds are exported as Structured Text; the ladder itself is not."
    )
    scripted: bool | None = Field(
        description="Whether the scripted model wrote the program. Null: not recorded."
    )
    draft_label: str
    verification: ExportVerification
    formats: list[ExportFormatOut]
