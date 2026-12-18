"""``auth.v1``: registration, sign-in, sessions, verification, reset, MFA and step-up.

Contract: docs/specs/auth.md. The router stays thin: the rules live in ``aiplc_core.identity``.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel, EmailStr, Field, StringConstraints, model_validator

from aiplc_api.deps import AuthDep, CurrentUserDep, RecentAuthDep, ServicesDep, require_recent_auth
from aiplc_api.security import (
    clear_mfa_cookie,
    clear_session_cookie,
    set_mfa_cookie,
    set_session_cookie,
)
from aiplc_core.identity.audit_types import AuditType
from aiplc_core.kernel.errors import ConflictError, InvalidCredentialsError, NotFoundError
from aiplc_core.kernel.http.deps import DbDep, MetaDep, SettingsDep, UowDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.modules.audit import record

router = APIRouter(prefix="/v1/auth", tags=["auth"])

# Passwords are checked by the service (NIST rules, auth.md §4); the schema only bounds size.
Password = Annotated[str, StringConstraints(min_length=1, max_length=1024)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Token = Annotated[str, StringConstraints(min_length=1, max_length=256)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]


class Accepted(BaseModel):
    status: Literal["accepted"] = "accepted"


class RegisterRequest(BaseModel):
    email: EmailStr = Field(max_length=320)
    password: Password
    display_name: DisplayName


class TokenRequest(BaseModel):
    token: Token


class SignInRequest(BaseModel):
    email: EmailStr = Field(max_length=320)
    password: Password


class SignInResponse(BaseModel):
    status: Literal["signed_in", "mfa_required"]


class MfaSignInRequest(BaseModel):
    code: Code = Field(description="A 6-digit TOTP code or a recovery code.")


class PasswordResetRequest(BaseModel):
    email: EmailStr = Field(max_length=320)


class PasswordResetConfirm(BaseModel):
    token: Token
    new_password: Password


class PasswordChange(BaseModel):
    current_password: Password
    new_password: Password


class ReauthenticateRequest(BaseModel):
    password: Password | None = None
    code: Code | None = None

    @model_validator(mode="after")
    def _exactly_one(self) -> ReauthenticateRequest:
        if (self.password is None) == (self.code is None):
            raise ValueError("Give exactly one of password or code.")
        return self


class SessionInfo(BaseModel):
    id: uuid.UUID
    created_at: datetime
    last_seen_at: datetime
    idle_expires_at: datetime
    absolute_expires_at: datetime
    ip_address: str | None
    user_agent: str | None
    current: bool


class SessionList(BaseModel):
    items: list[SessionInfo]


class MfaStatus(BaseModel):
    totp_enabled: bool
    recovery_codes_remaining: int


class TotpSetupResponse(BaseModel):
    secret: str = Field(description="Base32 secret, for manual entry.")
    otpauth_uri: str = Field(description="For a QR code in authenticator apps.")


class CodeRequest(BaseModel):
    code: Code


class RecoveryCodes(BaseModel):
    recovery_codes: list[str] = Field(description="Shown once. Each works once.")


# --- registration and verification -------------------------------------------------------


@router.post("/register", status_code=status.HTTP_202_ACCEPTED, responses=responses_for(422, 429))
async def register(
    body: RegisterRequest, services: ServicesDep, uow: UowDep, meta: MetaDep
) -> Accepted:
    """Create an account. The answer is the same whether or not the address has one."""
    await services.accounts.register(
        uow,
        email=str(body.email),
        password=body.password,
        display_name=body.display_name,
        meta=meta,
    )
    return Accepted()


@router.post(
    "/email-verification", status_code=status.HTTP_204_NO_CONTENT, responses=responses_for(400, 429)
)
async def verify_email(
    body: TokenRequest, services: ServicesDep, uow: UowDep, meta: MetaDep
) -> None:
    await services.accounts.verify_email(uow, token=body.token, meta=meta)


@router.post(
    "/email-verification/resend",
    status_code=status.HTTP_202_ACCEPTED,
    responses=responses_for(401, 429),
)
async def resend_verification(user: CurrentUserDep, services: ServicesDep, uow: UowDep) -> Accepted:
    await services.accounts.resend_verification(uow, user=user)
    return Accepted()


# --- sign-in and sign-out ----------------------------------------------------------------


@router.post("/sign-in", responses=responses_for(401, 422, 429))
async def sign_in(
    body: SignInRequest,
    request: Request,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> SignInResponse:
    result = await services.accounts.sign_in(
        uow,
        email=str(body.email),
        password=body.password,
        meta=meta,
        previous_token=request.cookies.get(settings.session_cookie_name),
    )
    if result.challenge_token is not None:
        clear_session_cookie(response, settings)
        set_mfa_cookie(response, settings, result.challenge_token)
    elif result.session is not None:
        clear_mfa_cookie(response, settings)
        set_session_cookie(
            response, settings, result.session.token, result.session.session.absolute_expires_at
        )
    return SignInResponse(status=result.status)


@router.post("/sign-in/mfa", responses=responses_for(401, 422, 429))
async def sign_in_mfa(
    body: MfaSignInRequest,
    request: Request,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> SignInResponse:
    issued = await services.accounts.complete_mfa(
        uow,
        challenge_token=request.cookies.get(settings.mfa_cookie_name),
        code=body.code,
        meta=meta,
    )
    clear_mfa_cookie(response, settings)
    set_session_cookie(response, settings, issued.token, issued.session.absolute_expires_at)
    return SignInResponse(status="signed_in")


@router.post("/sign-out", status_code=status.HTTP_204_NO_CONTENT)
async def sign_out(
    request: Request,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    await services.accounts.sign_out(
        uow, token=request.cookies.get(settings.session_cookie_name), meta=meta
    )
    clear_session_cookie(response, settings)
    clear_mfa_cookie(response, settings)


# --- passwords -----------------------------------------------------------------------------


@router.post(
    "/password-reset", status_code=status.HTTP_202_ACCEPTED, responses=responses_for(422, 429)
)
async def request_password_reset(
    body: PasswordResetRequest, services: ServicesDep, uow: UowDep, meta: MetaDep
) -> Accepted:
    """Send a reset link if the address has an account. The answer is the same either way."""
    await services.accounts.request_password_reset(uow, email=str(body.email), meta=meta)
    return Accepted()


@router.post(
    "/password-reset/confirm",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(400, 422, 429),
)
async def confirm_password_reset(
    body: PasswordResetConfirm, services: ServicesDep, uow: UowDep, meta: MetaDep
) -> None:
    """Set a new password; every session of the account is signed out."""
    await services.accounts.confirm_password_reset(
        uow, token=body.token, new_password=body.new_password, meta=meta
    )


@router.post(
    "/password", status_code=status.HTTP_204_NO_CONTENT, responses=responses_for(401, 422, 429)
)
async def change_password(
    body: PasswordChange,
    auth: AuthDep,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    """Change the password; other sessions are signed out and this one gets a new token."""
    token = await services.accounts.change_password(
        uow,
        session=auth.session,
        user=auth.user,
        current_password=body.current_password,
        new_password=body.new_password,
        meta=meta,
    )
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)


@router.post(
    "/reauthenticate",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(401, 422, 429),
)
async def reauthenticate(
    body: ReauthenticateRequest,
    auth: AuthDep,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    """Confirm the password (or a TOTP code) to unlock step-up actions for 10 minutes."""
    token = await services.accounts.reauthenticate(
        uow, session=auth.session, user=auth.user, password=body.password, code=body.code, meta=meta
    )
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)


# --- sessions ------------------------------------------------------------------------------


@router.get("/sessions", responses=responses_for(401))
async def list_sessions(auth: AuthDep, services: ServicesDep, db: DbDep) -> SessionList:
    rows = await services.sessions.list_active(db, auth.user.id)
    return SessionList(
        items=[
            SessionInfo(
                id=row.id,
                created_at=row.created_at,
                last_seen_at=row.last_seen_at,
                idle_expires_at=row.idle_expires_at,
                absolute_expires_at=row.absolute_expires_at,
                ip_address=row.ip_address,
                user_agent=row.user_agent,
                current=row.id == auth.session.id,
            )
            for row in rows
        ]
    )


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(401, 403, 404),
)
async def revoke_session(
    session_id: uuid.UUID,
    auth: AuthDep,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    db: DbDep,
    meta: MetaDep,
) -> None:
    """Revoke one session. Ending another session needs step-up (ASVS 5.0 V7.5.2)."""
    target = await services.sessions.get_active(db, auth.user.id, session_id)
    if target is None:
        raise NotFoundError("Session not found.")
    if target.id != auth.session.id:
        require_recent_auth(auth)
    await services.sessions.revoke(db, target)
    record(
        db,
        AuditType.SESSION_REVOKED,
        meta,
        actor_user_id=auth.user.id,
        details={"session_id": str(target.id)},
    )
    await db.commit()
    if target.id == auth.session.id:
        clear_session_cookie(response, settings)


@router.post(
    "/sessions/revoke-others",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(401, 403),
)
async def revoke_other_sessions(
    auth: RecentAuthDep, services: ServicesDep, db: DbDep, meta: MetaDep
) -> None:
    revoked = await services.sessions.revoke_all(db, auth.user.id, except_id=auth.session.id)
    record(
        db,
        AuditType.SESSION_REVOKED,
        meta,
        actor_user_id=auth.user.id,
        details={"others": True, "count": revoked},
    )
    await db.commit()


# --- MFA -----------------------------------------------------------------------------------


@router.get("/mfa", responses=responses_for(401))
async def mfa_status(user: CurrentUserDep, services: ServicesDep, db: DbDep) -> MfaStatus:
    return MfaStatus(
        totp_enabled=await services.mfa.is_enabled(db, user.id),
        recovery_codes_remaining=await services.mfa.recovery_codes_remaining(db, user.id),
    )


@router.post("/mfa/totp/setup", responses=responses_for(401, 403, 409))
async def mfa_totp_setup(
    auth: RecentAuthDep, services: ServicesDep, db: DbDep
) -> TotpSetupResponse:
    """Start TOTP setup (step-up). Confirm it with a code from the authenticator app."""
    setup = await services.mfa.begin_setup(db, auth.user)
    if setup is None:
        raise ConflictError("Two-step verification is already on.")
    await db.commit()
    return TotpSetupResponse(secret=setup.secret, otpauth_uri=setup.otpauth_uri)


@router.post("/mfa/totp/confirm", responses=responses_for(401, 403, 409, 422))
async def mfa_totp_confirm(
    body: CodeRequest,
    auth: RecentAuthDep,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    db: DbDep,
    meta: MetaDep,
) -> RecoveryCodes:
    try:
        codes = await services.mfa.confirm_setup(db, auth.user.id, body.code)
    except LookupError as exc:
        raise ConflictError("Start two-step verification setup first.") from exc
    if codes is None:
        raise InvalidCredentialsError("The code is incorrect.")
    token = await services.sessions.rotate(db, auth.session)
    record(db, AuditType.MFA_ENABLED, meta, actor_user_id=auth.user.id)
    await db.commit()
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)
    return RecoveryCodes(recovery_codes=codes)


@router.delete(
    "/mfa/totp", status_code=status.HTTP_204_NO_CONTENT, responses=responses_for(401, 403, 409)
)
async def mfa_totp_disable(
    auth: RecentAuthDep,
    response: Response,
    services: ServicesDep,
    settings: SettingsDep,
    db: DbDep,
    meta: MetaDep,
) -> None:
    if not await services.mfa.disable(db, auth.user.id):
        raise ConflictError("Two-step verification is not on.")
    token = await services.sessions.rotate(db, auth.session)
    record(db, AuditType.MFA_DISABLED, meta, actor_user_id=auth.user.id)
    await db.commit()
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)


@router.post("/mfa/recovery-codes", responses=responses_for(401, 403, 409))
async def mfa_regenerate_recovery_codes(
    auth: RecentAuthDep, services: ServicesDep, db: DbDep, meta: MetaDep
) -> RecoveryCodes:
    if not await services.mfa.is_enabled(db, auth.user.id):
        raise ConflictError("Two-step verification is not on.")
    codes = await services.mfa.regenerate_recovery_codes(db, auth.user.id)
    record(db, AuditType.MFA_RECOVERY_CODES_REGENERATED, meta, actor_user_id=auth.user.id)
    await db.commit()
    return RecoveryCodes(recovery_codes=codes)
