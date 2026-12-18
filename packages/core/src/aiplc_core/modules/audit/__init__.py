"""Audit module: the append-only audit log (``audit_events``).

Public interface: ``record`` writes one event in the caller's transaction. Each module owns its
event types (a ``StrEnum`` of ``<area>.<event>`` values).
"""

from aiplc_core.modules.audit import models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the table
from aiplc_core.modules.audit.service import record

__all__ = ["record"]
