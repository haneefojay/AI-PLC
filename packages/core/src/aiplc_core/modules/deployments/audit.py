"""The audit event types this module records (``deployment.*`` and ``target.*``)."""

from __future__ import annotations

from enum import StrEnum


class DeploymentAudit(StrEnum):
    REQUESTED = "deployment.requested"
    APPROVED = "deployment.approved"
    REPLACED = "deployment.replaced"
    RUNNING = "deployment.running"
    FAILED = "deployment.failed"
    STOP_REQUESTED = "deployment.stop_requested"
    STOPPED = "deployment.stopped"
    EXPIRED = "deployment.expired"


class TargetAudit(StrEnum):
    REGISTERED = "target.registered"
    CHANGED = "target.changed"
