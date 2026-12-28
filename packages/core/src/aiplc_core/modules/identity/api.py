"""``auth.v1``: registration, sign-in, sessions, verification, reset, MFA and step-up.

Contract: docs/specs/auth.md. The router stays thin: the rules live in the identity services.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Request, Response, status

from aiplc_core.kernel.errors import ConflictError, InvalidCredentialsError, NotFoundError
from aiplc_core.kernel.http.deps import DbDep, KernelDep, MetaDep, SettingsDep, UowDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.modules.audit import record
from aiplc_core.modules.identity.audit import AuditType
from aiplc_core.modules.identity.cookies import (
    clear_mfa_cookie,
    clear_session_cookie,
    set_mfa_cookie,
    set_session_cookie,
)
from aiplc_core.modules.identity.deps import (
    FactorChangeDep,
    IdentityDep,
    RecentAuthDep,
    SessionDep,
    require_recent_auth,
)
from aiplc_core.modules.identity.models import MfaMethod, User
from aiplc_core.modules.identity.schemas import (
    Accepted,
    CodeRequest,
    MfaSignInRequest,
    MfaStatus,
    PasswordChange,
    PasswordResetConfirm,
    PasswordResetRequest,
    ReauthenticateRequest,
    RecoveryCodes,
    RecoveryProof,
    RegisterRequest,
    SessionInfo,
    SessionList,
    SignInRequest,
    SignInResponse,
    TokenRequest,
    TotpSetupResponse,
)
from aiplc_core.modules.identity.services.recovery import cancel, respond

router = APIRouter(prefix="/v1/auth", tags=["auth"])

# --- registration and verification -------------------------------------------------------


@router.post(
    "/register", status_code=status.HTTP_202_ACCEPTED, responses=responses_for(400, 403, 422, 429)
)
async def register(
    body: RegisterRequest, identity: IdentityDep, uow: UowDep, meta: MetaDep
) -> Accepted:
    """Create an account. The answer is the same whether or not the address has one."""
    await identity.accounts.register(
        uow,
        email=str(body.email),
        password=body.password,
        display_name=body.display_name,
        beta_token=body.beta_token,
        meta=meta,
    )
    return Accepted()


@router.post(
    "/email-verification", status_code=status.HTTP_204_NO_CONTENT, responses=responses_for(400, 429)
)
async def verify_email(
    body: TokenRequest, identity: IdentityDep, uow: UowDep, meta: MetaDep
) -> None:
    await identity.accounts.verify_email(uow, token=body.token, meta=meta)


@router.post(
    "/email-verification/resend",
    status_code=status.HTTP_202_ACCEPTED,
    responses=responses_for(401, 429),
)
async def resend_verification(auth: SessionDep, identity: IdentityDep, uow: UowDep) -> Accepted:
    await identity.accounts.resend_verification(uow, user=auth.user)
    return Accepted()


# --- sign-in and sign-out ----------------------------------------------------------------


@router.post("/sign-in", responses=responses_for(401, 403, 422, 429))
async def sign_in(
    body: SignInRequest,
    request: Request,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> SignInResponse:
    result = await identity.accounts.sign_in(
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
    identity: IdentityDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> SignInResponse:
    issued = await identity.accounts.complete_mfa(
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
    identity: IdentityDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    await identity.accounts.sign_out(
        uow, token=request.cookies.get(settings.session_cookie_name), meta=meta
    )
    clear_session_cookie(response, settings)
    clear_mfa_cookie(response, settings)


# --- passwords -----------------------------------------------------------------------------


@router.post(
    "/password-reset", status_code=status.HTTP_202_ACCEPTED, responses=responses_for(422, 429)
)
async def request_password_reset(
    body: PasswordResetRequest, identity: IdentityDep, uow: UowDep, meta: MetaDep
) -> Accepted:
    """Send a reset link if the address has an account. The answer is the same either way."""
    await identity.accounts.request_password_reset(uow, email=str(body.email), meta=meta)
    return Accepted()


@router.post(
    "/password-reset/confirm",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(400, 422, 429),
)
async def confirm_password_reset(
    body: PasswordResetConfirm, identity: IdentityDep, uow: UowDep, meta: MetaDep
) -> None:
    """Set a new password; every session of the account is signed out."""
    await identity.accounts.confirm_password_reset(
        uow, token=body.token, new_password=body.new_password, meta=meta
    )


@router.post(
    "/password", status_code=status.HTTP_204_NO_CONTENT, responses=responses_for(401, 422, 429)
)
async def change_password(
    body: PasswordChange,
    auth: SessionDep,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    """Change the password; other sessions are signed out and this one gets a new token."""
    token = await identity.accounts.change_password(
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
    auth: SessionDep,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    """Confirm the password, or a TOTP or recovery code, to unlock step-up actions for 10 minutes.

    Only a code unlocks the actions that need the second factor (``mfa_required``)."""
    token = await identity.accounts.reauthenticate(
        uow, session=auth.session, user=auth.user, password=body.password, code=body.code, meta=meta
    )
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)


# --- sessions ------------------------------------------------------------------------------


@router.get("/sessions", responses=responses_for(401))
async def list_sessions(auth: SessionDep, identity: IdentityDep, db: DbDep) -> SessionList:
    rows = await identity.sessions.list_active(db, auth.user.id)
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
    auth: SessionDep,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    db: DbDep,
    meta: MetaDep,
) -> None:
    """Revoke one session. Ending another session needs step-up (ASVS 5.0 V7.5.2)."""
    target = await identity.sessions.get_active(db, auth.user.id, session_id)
    if target is None:
        raise NotFoundError("Session not found.")
    if target.id != auth.session.id:
        require_recent_auth(auth)
    await identity.sessions.revoke(db, target)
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
    auth: RecentAuthDep, identity: IdentityDep, db: DbDep, meta: MetaDep
) -> None:
    revoked = await identity.sessions.revoke_all(db, auth.user.id, except_id=auth.session.id)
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
async def mfa_status(auth: SessionDep, identity: IdentityDep, db: DbDep) -> MfaStatus:
    return MfaStatus(
        totp_enabled=await identity.mfa.is_enabled(db, auth.user.id),
        recovery_codes_remaining=await identity.mfa.recovery_codes_remaining(db, auth.user.id),
    )


@router.post("/mfa/totp/setup", responses=responses_for(401, 403, 409))
async def mfa_totp_setup(
    auth: RecentAuthDep, identity: IdentityDep, db: DbDep
) -> TotpSetupResponse:
    """Start TOTP setup (step-up). Confirm it with a code from the authenticator app."""
    setup = await identity.mfa.begin_setup(db, auth.user)
    if setup is None:
        raise ConflictError("Two-step verification is already on.")
    await db.commit()
    return TotpSetupResponse(secret=setup.secret, otpauth_uri=setup.otpauth_uri)


@router.post("/mfa/totp/confirm", responses=responses_for(401, 403, 409, 422))
async def mfa_totp_confirm(
    body: CodeRequest,
    auth: RecentAuthDep,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    db: DbDep,
    meta: MetaDep,
) -> RecoveryCodes:
    try:
        codes = await identity.mfa.confirm_setup(db, auth.user.id, body.code)
    except LookupError as exc:
        raise ConflictError("Start two-step verification setup first.") from exc
    if codes is None:
        raise InvalidCredentialsError("The code is incorrect.")
    token = await identity.sessions.rotate(db, auth.session)
    identity.sessions.mark_mfa_verified(auth.session, MfaMethod.TOTP)
    record(db, AuditType.MFA_ENABLED, meta, actor_user_id=auth.user.id)
    await db.commit()
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)
    return RecoveryCodes(recovery_codes=codes)


@router.delete(
    "/mfa/totp", status_code=status.HTTP_204_NO_CONTENT, responses=responses_for(401, 403, 409)
)
async def mfa_totp_disable(
    auth: FactorChangeDep,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    kernel: KernelDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    db = uow.session
    # A pending recovery must never remove a newly enrolled authenticator.
    await db.get(User, auth.user.id, with_for_update=True)
    await cancel(uow, kernel, auth.user, required=False)
    if not await identity.mfa.disable(db, auth.user.id):
        raise ConflictError("Two-step verification is not on.")
    await identity.sessions.forget_mfa(db, auth.user.id)
    token = await identity.sessions.rotate(db, auth.session)
    record(db, AuditType.MFA_DISABLED, meta, actor_user_id=auth.user.id)
    await uow.commit()
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)


@router.post("/mfa/recovery-codes", responses=responses_for(401, 403, 409))
async def mfa_regenerate_recovery_codes(
    auth: FactorChangeDep, identity: IdentityDep, db: DbDep, meta: MetaDep
) -> RecoveryCodes:
    if not await identity.mfa.is_enabled(db, auth.user.id):
        raise ConflictError("Two-step verification is not on.")
    codes = await identity.mfa.regenerate_recovery_codes(db, auth.user.id)
    record(db, AuditType.MFA_RECOVERY_CODES_REGENERATED, meta, actor_user_id=auth.user.id)
    await db.commit()
    return RecoveryCodes(recovery_codes=codes)


@router.post("/mfa-reset/confirm", status_code=204, responses=responses_for(400, 401, 422, 429))
async def confirm_recovery(
    body: RecoveryProof, kernel: KernelDep, identity: IdentityDep, meta: MetaDep, uow: UowDep
) -> None:
    await respond(uow, kernel, identity, meta, body.token, body.password)


@router.post("/mfa-reset/cancel", status_code=204, responses=responses_for(400, 422, 429))
async def cancel_recovery(
    body: TokenRequest, kernel: KernelDep, identity: IdentityDep, meta: MetaDep, uow: UowDep
) -> None:
    await respond(uow, kernel, identity, meta, body.token, None)


@router.post("/deletion/cancel", status_code=204, responses=responses_for(400, 422, 429))
async def cancel_account_deletion(
    body: TokenRequest, kernel: KernelDep, db: DbDep, meta: MetaDep
) -> None:
    from .services.data import cancel_deletion

    await cancel_deletion(db, kernel, body.token, meta)
