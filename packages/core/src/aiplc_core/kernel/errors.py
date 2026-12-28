"""Domain errors that map to the canonical API error envelope.

See ``docs/specs/api-conventions.md`` section 3. Services raise these; the API layer turns them
into HTTP responses. This module has no web-framework dependency.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Any, ClassVar


class ErrorCode(StrEnum):
    BAD_REQUEST = "bad_request"
    INVALID_TOKEN = "invalid_token"  # noqa: S105 - an error code
    UNAUTHORIZED = "unauthorized"
    INVALID_CREDENTIALS = "invalid_credentials"
    POLICY_ACCEPTANCE_REQUIRED = "policy_acceptance_required"
    FORBIDDEN = "forbidden"
    EMAIL_NOT_VERIFIED = "email_not_verified"
    REAUTHENTICATION_REQUIRED = "reauthentication_required"
    MFA_REQUIRED = "mfa_required"
    MFA_SETUP_REQUIRED = "mfa_setup_required"
    ACCOUNT_SUSPENDED = "account_suspended"
    ORGANIZATION_SUSPENDED = "organization_suspended"
    AI_PAUSED = "ai_paused"
    RUNS_PAUSED = "runs_paused"
    REGISTRATION_CLOSED = "registration_closed"
    TOTP_REQUIRED = "totp_required"
    OFF_SITE = "off_site"
    NOT_FOUND = "not_found"
    METHOD_NOT_ALLOWED = "method_not_allowed"
    CONFLICT = "conflict"
    APPROVAL_CHANGED = "approval_changed"
    PAYLOAD_TOO_LARGE = "payload_too_large"
    VALIDATION_ERROR = "validation_error"
    NOT_DEPLOYABLE = "not_deployable"
    RATE_LIMITED = "rate_limited"
    INTERNAL_ERROR = "internal_error"
    SERVICE_UNAVAILABLE = "service_unavailable"
    TIMEOUT = "timeout"


# HTTP status, default message and retryability for every code.
ERROR_CATALOGUE: dict[ErrorCode, tuple[int, str, bool]] = {
    ErrorCode.BAD_REQUEST: (400, "The request is malformed.", False),
    ErrorCode.INVALID_TOKEN: (400, "This link is invalid or has expired.", False),
    ErrorCode.UNAUTHORIZED: (401, "Authentication is required.", False),
    ErrorCode.INVALID_CREDENTIALS: (401, "Email or password is incorrect.", False),
    ErrorCode.POLICY_ACCEPTANCE_REQUIRED: (
        403,
        "Review the current terms and privacy notice.",
        False,
    ),
    ErrorCode.FORBIDDEN: (403, "You are not allowed to do this.", False),
    ErrorCode.EMAIL_NOT_VERIFIED: (403, "Verify your email address to continue.", False),
    ErrorCode.REAUTHENTICATION_REQUIRED: (403, "Confirm your password to continue.", False),
    ErrorCode.MFA_REQUIRED: (403, "Enter a code from your authenticator app to continue.", False),
    ErrorCode.MFA_SETUP_REQUIRED: (403, "Turn on two-step verification to continue.", False),
    ErrorCode.ACCOUNT_SUSPENDED: (403, "This account is suspended.", False),
    ErrorCode.ORGANIZATION_SUSPENDED: (403, "This organisation is suspended.", False),
    ErrorCode.AI_PAUSED: (403, "AI calls are paused.", False),
    ErrorCode.RUNS_PAUSED: (403, "New runs are paused.", False),
    ErrorCode.REGISTRATION_CLOSED: (403, "Registration is closed.", False),
    ErrorCode.TOTP_REQUIRED: (403, "Enter a current authenticator code.", False),
    ErrorCode.OFF_SITE: (403, "This is only possible at the rig, on the site's computer.", False),
    ErrorCode.NOT_FOUND: (404, "Not found.", False),
    ErrorCode.METHOD_NOT_ALLOWED: (405, "Method not allowed.", False),
    ErrorCode.CONFLICT: (409, "The request conflicts with the current state.", False),
    ErrorCode.APPROVAL_CHANGED: (
        409,
        "Something changed since the review, or it is too old. Review the deployment again.",
        False,
    ),
    ErrorCode.PAYLOAD_TOO_LARGE: (413, "The request body is too large.", False),
    ErrorCode.VALIDATION_ERROR: (422, "The request is invalid.", False),
    ErrorCode.NOT_DEPLOYABLE: (422, "This run cannot be deployed to this target.", False),
    ErrorCode.RATE_LIMITED: (429, "Too many requests. Try again later.", True),
    ErrorCode.INTERNAL_ERROR: (500, "Something went wrong on our side.", True),
    ErrorCode.SERVICE_UNAVAILABLE: (503, "A required service is unavailable.", True),
    ErrorCode.TIMEOUT: (504, "The operation did not finish in time.", True),
}

# The generic code for each status: the first catalogue entry with that status. More specific
# codes that share a status (``invalid_credentials`` for 401) are raised explicitly.
_STATUS_TO_CODE: dict[int, ErrorCode] = {}
for _code, (_status, _, _) in ERROR_CATALOGUE.items():
    _STATUS_TO_CODE.setdefault(_status, _code)


def code_for_status(status: int) -> ErrorCode:
    """Return the error code for an HTTP status, falling back by status class."""
    if status in _STATUS_TO_CODE:
        return _STATUS_TO_CODE[status]
    return ErrorCode.INTERNAL_ERROR if status >= 500 else ErrorCode.BAD_REQUEST


class AppError(Exception):
    """Base class for errors that are safe to show to API clients."""

    code: ClassVar[ErrorCode] = ErrorCode.INTERNAL_ERROR

    def __init__(
        self, message: str | None = None, *, details: list[dict[str, Any]] | None = None
    ) -> None:
        status, default_message, retryable = ERROR_CATALOGUE[self.code]
        self.status = status
        self.message = message or default_message
        self.retryable = retryable
        self.details = details
        super().__init__(self.message)


class BadRequestError(AppError):
    code = ErrorCode.BAD_REQUEST


class InvalidTokenError(AppError):
    code = ErrorCode.INVALID_TOKEN


class UnauthorizedError(AppError):
    code = ErrorCode.UNAUTHORIZED


class InvalidCredentialsError(AppError):
    code = ErrorCode.INVALID_CREDENTIALS


class EmailNotVerifiedError(AppError):
    code = ErrorCode.EMAIL_NOT_VERIFIED


class ReauthenticationRequiredError(AppError):
    code = ErrorCode.REAUTHENTICATION_REQUIRED


class MfaRequiredError(AppError):
    """The session has no recent proof of the second factor."""

    code = ErrorCode.MFA_REQUIRED


class MfaSetupRequiredError(AppError):
    """The account has no second factor to prove."""

    code = ErrorCode.MFA_SETUP_REQUIRED


class PolicyAcceptanceRequiredError(AppError):
    code = ErrorCode.POLICY_ACCEPTANCE_REQUIRED


class ForbiddenError(AppError):
    code = ErrorCode.FORBIDDEN


class OffSiteError(AppError):
    """Only the instance at the rig does this, for a request from its own machine."""

    code = ErrorCode.OFF_SITE


class NotFoundError(AppError):
    code = ErrorCode.NOT_FOUND


class ConflictError(AppError):
    code = ErrorCode.CONFLICT


class ApprovalChangedError(AppError):
    """The approval token is not valid for what would be deployed now."""

    code = ErrorCode.APPROVAL_CHANGED


class NotDeployableError(AppError):
    """The run does not qualify for the target; ``details`` has a ``reason`` for each problem."""

    code = ErrorCode.NOT_DEPLOYABLE


class ValidationFailedError(AppError):
    """Input that passed the schema but broke a rule only a service can check (422)."""

    code = ErrorCode.VALIDATION_ERROR


class PayloadTooLargeError(AppError):
    code = ErrorCode.PAYLOAD_TOO_LARGE


class RateLimitedError(AppError):
    code = ErrorCode.RATE_LIMITED

    def __init__(
        self,
        message: str | None = None,
        *,
        retry_after_seconds: int | None = None,
        details: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(message, details=details)
        self.retry_after_seconds = retry_after_seconds


class ServiceUnavailableError(AppError):
    code = ErrorCode.SERVICE_UNAVAILABLE


class OperationTimeoutError(AppError):
    """Work that was stopped because it exceeded its time limit (named to avoid the built-in)."""

    code = ErrorCode.TIMEOUT


class AccountSuspendedError(AppError):
    code = ErrorCode.ACCOUNT_SUSPENDED


class OrganizationSuspendedError(AppError):
    code = ErrorCode.ORGANIZATION_SUSPENDED


class AiPausedError(AppError):
    code = ErrorCode.AI_PAUSED


class RunsPausedError(AppError):
    code = ErrorCode.RUNS_PAUSED


class RegistrationClosedError(AppError):
    code = ErrorCode.REGISTRATION_CLOSED


class TotpRequiredError(AppError):
    code = ErrorCode.TOTP_REQUIRED
