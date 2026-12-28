"""Identity's audit event types: ``auth.*`` (docs/specs/auth.md §10). Values are stored as-is."""

from __future__ import annotations

from enum import StrEnum


class AuditType(StrEnum):
    ACCEPTED = "auth.terms.accepted"
    EXPORTED = "auth.data.exported"
    REQUESTED = "auth.deletion.requested"
    CANCELLED = "auth.deletion.cancelled"
    DELETED = "auth.deleted"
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
    RESET_CONFIRMED = "auth.mfa_reset.confirmed"
    RESET_CANCELLED = "auth.mfa_reset.cancelled"
    RESET_COMPLETED = "auth.mfa_reset.completed"
