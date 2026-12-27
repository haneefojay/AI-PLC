"""Audit module: the append-only audit log (``audit_events``).

Public interface: ``record`` writes one event in the caller's transaction, and
``organization_events`` reads an organisation's events back. Each module owns its
event types (a ``StrEnum`` of ``<area>.<event>`` values).
"""

from aiplc_core.modules.audit import models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the table
from aiplc_core.modules.audit.models import AuditEvent
from aiplc_core.modules.audit.service import organization_events, record

from .staff import StaffActor, StaffEvent

__all__ = ["AuditEvent", "StaffActor", "StaffEvent", "organization_events", "record"]
