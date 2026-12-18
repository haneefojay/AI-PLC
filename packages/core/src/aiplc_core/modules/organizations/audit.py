"""The audit event types this module records (``org.*``)."""

from __future__ import annotations

from enum import StrEnum


class AuditType(StrEnum):
    ORG_CREATED = "org.created"
    ORG_RENAMED = "org.renamed"
    MEMBER_ROLE_CHANGED = "org.member.role_changed"
    MEMBER_REMOVED = "org.member.removed"
    MEMBER_LEFT = "org.member.left"
    INVITATION_CREATED = "org.invitation.created"
    INVITATION_REVOKED = "org.invitation.revoked"
    INVITATION_ACCEPTED = "org.invitation.accepted"
