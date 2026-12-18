"""Audit event types of identity and organisations (values stored in ``audit_events``)."""

from __future__ import annotations

from enum import StrEnum


class AuditType(StrEnum):
    REGISTERED = "auth.registered"
    SIGN_IN_SUCCEEDED = "auth.sign_in.succeeded"
    SIGN_IN_FAILED = "auth.sign_in.failed"
    SIGNED_OUT = "auth.signed_out"
    PASSWORD_CHANGED = "auth.password.changed"  # noqa: S105 - an event name
    PASSWORD_RESET_REQUESTED = "auth.password.reset_requested"  # noqa: S105 - an event name
    PASSWORD_RESET_COMPLETED = "auth.password.reset_completed"  # noqa: S105 - an event name
    EMAIL_VERIFIED = "auth.email.verified"
    REAUTHENTICATED = "auth.reauthenticated"
    MFA_ENABLED = "auth.mfa.enabled"
    MFA_DISABLED = "auth.mfa.disabled"
    MFA_RECOVERY_CODES_REGENERATED = "auth.mfa.recovery_codes_regenerated"
    MFA_RECOVERY_CODE_USED = "auth.mfa.recovery_code_used"
    SESSION_REVOKED = "auth.session.revoked"
    ORG_CREATED = "org.created"
    ORG_RENAMED = "org.renamed"
    MEMBER_ROLE_CHANGED = "org.member.role_changed"
    MEMBER_REMOVED = "org.member.removed"
    MEMBER_LEFT = "org.member.left"
    INVITATION_CREATED = "org.invitation.created"
    INVITATION_REVOKED = "org.invitation.revoked"
    INVITATION_ACCEPTED = "org.invitation.accepted"
