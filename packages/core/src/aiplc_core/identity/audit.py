"""Audit events (docs/specs/auth.md §10), written in the same transaction as the change."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.db.models import AuditEvent

MAX_USER_AGENT = 256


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


@dataclass(frozen=True)
class RequestMeta:
    """Who is asking, from where: the client IP and user agent of the request."""

    ip_address: str | None = None
    user_agent: str | None = None

    @property
    def short_user_agent(self) -> str | None:
        return self.user_agent[:MAX_USER_AGENT] if self.user_agent else None


def record(
    db: AsyncSession,
    event_type: AuditType,
    meta: RequestMeta,
    *,
    actor_user_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    subject_user_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditEvent(
            event_type=event_type.value,
            actor_user_id=actor_user_id,
            organization_id=organization_id,
            subject_user_id=subject_user_id,
            ip_address=meta.ip_address,
            user_agent=meta.short_user_agent,
            details=details or {},
        )
    )
