"""The audit event types this module records (``run.*``)."""

from __future__ import annotations

from enum import StrEnum


class AuditType(StrEnum):
    RUN_CREATED = "run.created"
    RUN_CANCELLED = "run.cancelled"
