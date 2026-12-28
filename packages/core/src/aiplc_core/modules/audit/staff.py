"""Shared audit context. Only admin authenticates operators and constructs these."""

from dataclasses import dataclass
from enum import StrEnum
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ForbiddenError, ValidationFailedError
from aiplc_core.kernel.http.request import RequestMeta

from .service import record


class StaffEvent(StrEnum):
    VIEW = "admin.viewed"
    GRANT = "admin.role.granted"
    REVOKE = "admin.role.revoked"
    SUSPEND = "admin.user.suspended"
    DELETE_ACCOUNT = "admin.user.deletion_requested"
    RESTORE = "admin.user.reactivated"
    LOGOUT = "admin.user.sessions_revoked"
    VERIFY = "admin.user.verification_sent"
    PASSWORD = "admin.user.password_reset_sent"  # noqa: S105
    START = "admin.user.mfa_reset_started"
    CANCEL = "admin.user.mfa_reset_cancelled"
    USER_LIMIT = "admin.user.limit_changed"
    ORG_LIMIT = "admin.organization.limit_changed"
    FREEZE = "admin.organization.suspended"
    UNFREEZE = "admin.organization.reactivated"
    STOP = "admin.run.cancelled"
    BUDGET = "admin.usage.budget_changed"
    AI_OFF = "admin.ai.paused"
    AI_ON = "admin.ai.resumed"
    RUNS_OFF = "admin.runs.paused"
    RUNS_ON = "admin.runs.resumed"
    ALL = "admin.sessions.revoked"
    MODE = "admin.registration.changed"
    INVITE = "admin.invitation.created"
    WITHDRAW = "admin.invitation.revoked"


SUPPORT = frozenset({StaffEvent.VIEW, StaffEvent.VERIFY, StaffEvent.PASSWORD, StaffEvent.LOGOUT})


@dataclass(frozen=True)
class StaffActor:
    user_id: UUID | None
    role: str
    meta: RequestMeta
    reason: str = ""
    os_user: str | None = None

    def check(self, action: StaffEvent = StaffEvent.VIEW, *, admin: bool = False) -> None:
        if self.role != "administrator" and (
            self.role != "support" or admin or action not in SUPPORT
        ):
            raise ForbiddenError()
        if action in (StaffEvent.GRANT, StaffEvent.REVOKE) and not self.os_user:
            raise ForbiddenError()
        if action != StaffEvent.VIEW and not 1 <= len(self.reason.strip()) <= 200:
            raise ValidationFailedError("Give a reason (1-200 characters).")

    def log(
        self,
        db: AsyncSession,
        action: StaffEvent,
        *,
        user: UUID | None = None,
        org: UUID | None = None,
        **facts: str,
    ) -> None:
        self.check(action)
        if self.os_user:
            facts["os_user"] = self.os_user
        if self.reason:
            facts["reason"] = self.reason
        record(
            db,
            action,
            self.meta,
            actor_user_id=self.user_id,
            subject_user_id=user,
            organization_id=org,
            details=facts,
        )
