"""Account flows: registration, verification, sign-in, MFA sign-in, reset, password change and
step-up (docs/specs/auth.md §6-§7).

Rules applied here, not in the routers:

- No account enumeration: registration and reset requests behave the same for known and
  unknown addresses; sign-in checks a dummy hash for unknown addresses.
- Rate limits and progressive backoff (auth.md §9).
- Audit events in the same transaction (auth.md §10); emails enqueued only after commit.
- Password hashing runs in a worker thread so it never blocks the event loop.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import SecretBox, hash_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import (
    AccountSuspendedError,
    InvalidCredentialsError,
    InvalidTokenError,
    RateLimitedError,
    RegistrationClosedError,
    ValidationFailedError,
)
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.mail.outbox import queue_email
from aiplc_core.kernel.ratelimit import Backoff, RateLimiter, Window
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.audit import record
from aiplc_core.modules.identity.audit import AuditType
from aiplc_core.modules.identity.emails import EmailTemplate
from aiplc_core.modules.identity.hooks import (
    ActiveOrganizationResolver,
    UserRegisteredHook,
    no_active_organization,
    no_registration_hook,
)
from aiplc_core.modules.identity.models import (
    BetaInvitation,
    MfaMethod,
    RegistrationMode,
    TokenPurpose,
    User,
    UserSession,
)
from aiplc_core.modules.identity.services import tokens
from aiplc_core.modules.identity.services.mfa import MfaService
from aiplc_core.modules.identity.services.passwords import PasswordHasher, check_password
from aiplc_core.modules.identity.services.sessions import IssuedSession, SessionService

log = get_logger("aiplc.identity.accounts")

# Rate limits (auth.md §9).
SIGN_IN_IP = Window(limit=30, seconds=600)
REGISTER_IP = Window(limit=10, seconds=3600)
REGISTER_EMAIL = Window(limit=3, seconds=3600)
RESET_IP = Window(limit=10, seconds=3600)
RESET_EMAIL = Window(limit=3, seconds=3600)
RESEND_USER = Window(limit=3, seconds=3600)
TOKEN_IP = Window(limit=30, seconds=600)
FAILURE_BACKOFF = Backoff()

TOO_MANY = "Too many attempts. Try again later."


def normalize_email(email: str) -> str:
    return email.strip().casefold()


def password_error(problem_type: str, message: str, field: str) -> ValidationFailedError:
    return ValidationFailedError(
        message,
        details=[{"location": ["body", field], "message": message, "type": problem_type}],
    )


@dataclass(frozen=True)
class SignInResult:
    status: Literal["signed_in", "mfa_required"]
    session: IssuedSession | None = None
    challenge_token: str | None = None


class AccountService:
    def __init__(
        self,
        settings: Settings,
        *,
        hasher: PasswordHasher,
        sessions: SessionService,
        mfa: MfaService,
        limiter: RateLimiter,
        box: SecretBox,
        on_registered: UserRegisteredHook = no_registration_hook,
        active_organization: ActiveOrganizationResolver = no_active_organization,
    ) -> None:
        self._settings = settings
        self._hasher = hasher
        self._sessions = sessions
        self._mfa = mfa
        self._limiter = limiter
        self._box = box
        self._on_registered = on_registered
        self._active_organization = active_organization

    # --- helpers --------------------------------------------------------------------------

    async def _limit(self, scope: str, key: str | None, window: Window) -> None:
        if key is None:
            return
        retry = await self._limiter.hit(scope, key, window)
        if retry is not None:
            raise RateLimitedError(TOO_MANY, retry_after_seconds=retry)

    async def _check_block(self, scope: str, key: str) -> None:
        retry = await self._limiter.blocked_for(scope, key)
        if retry is not None:
            raise RateLimitedError(TOO_MANY, retry_after_seconds=retry)

    def _link(self, path: str, token: str) -> str:
        return f"{self._settings.web_base_url.rstrip('/')}{path}#token={token}"

    async def _verify_password(
        self, password: str, password_hash: str | None
    ) -> tuple[bool, str | None]:
        return await asyncio.to_thread(self._hasher.verify, password, password_hash)

    async def password_matches(self, user: User, password: str) -> bool:
        ok, _ = await self._verify_password(password, user.password_hash)
        return ok

    async def _hash_password(self, password: str) -> str:
        return await asyncio.to_thread(self._hasher.hash, password)

    @staticmethod
    async def user_by_email(db: AsyncSession, email: str) -> User | None:
        return await db.scalar(select(User).where(User.email_normalized == normalize_email(email)))

    def _queue_verification(
        self, uow: UnitOfWork, user: User, token: str, token_id: uuid.UUID
    ) -> None:
        queue_email(
            uow,
            self._box,
            template=EmailTemplate.VERIFY_EMAIL,
            to=user.email,
            user_id=user.id,
            send_key=f"{EmailTemplate.VERIFY_EMAIL.value}:{token_id}",
            context={
                "display_name": user.display_name,
                "link": self._link("/verify-email", token),
                "expires_in": "24 hours",
            },
        )

    def _queue_password_changed(self, uow: UnitOfWork, user: User) -> None:
        queue_email(
            uow,
            self._box,
            template=EmailTemplate.PASSWORD_CHANGED,
            to=user.email,
            user_id=user.id,
            context={
                "display_name": user.display_name,
                "reset_link": f"{self._settings.web_base_url.rstrip('/')}/forgot-password",
            },
        )

    # --- registration and verification ------------------------------------------------------

    async def register(
        self,
        uow: UnitOfWork,
        *,
        email: str,
        password: str,
        display_name: str,
        meta: RequestMeta,
        beta_token: str | None = None,
    ) -> None:
        """Always returns normally (202): an existing address receives an email instead."""
        await self._limit("register_ip", meta.ip_address, REGISTER_IP)
        await self._limit("register_email", normalize_email(email), REGISTER_EMAIL)
        problem = check_password(password, email=email)
        if problem is not None:
            raise password_error(problem.type, problem.message, "password")

        db = uow.session
        gate = await db.get(RegistrationMode, 1)
        if gate and gate.mode == "closed":
            raise RegistrationClosedError()
        if beta_token or (gate and gate.mode == "invitation"):
            invite = await db.scalar(
                select(BetaInvitation)
                .where(
                    BetaInvitation.token_hash == hash_token(beta_token or ""),
                    BetaInvitation.email == normalize_email(email),
                    BetaInvitation.revoked_at.is_(None),
                    BetaInvitation.used_at.is_(None),
                    BetaInvitation.expires_at > utcnow(),
                )
                .with_for_update()
            )
            if not invite:
                raise InvalidTokenError()
            invite.used_at = utcnow()
        existing = await self.user_by_email(db, email)
        # Hash in both branches so the response takes as long either way.
        password_hash = await self._hash_password(password)
        if existing is not None:
            self._queue_account_exists(uow, existing)
            await uow.commit()
            return

        user = User(
            email=email.strip(),
            email_normalized=normalize_email(email),
            display_name=display_name.strip(),
            password_hash=password_hash,
        )
        db.add(user)
        try:
            await db.flush()
        except IntegrityError:
            # Registered concurrently: behave as for an existing address.
            await uow.rollback()
            existing = await self.user_by_email(db, email)
            if existing is not None:
                self._queue_account_exists(uow, existing)
                await uow.commit()
            return
        token, row = await tokens.issue(db, user.id, TokenPurpose.EMAIL_VERIFICATION)
        self._queue_verification(uow, user, token, row.id)
        record(db, AuditType.REGISTERED, meta, actor_user_id=user.id)
        # The personal organisation, in the same transaction (organizations implements the hook).
        user.last_active_organization_id = await self._on_registered(uow, user=user, meta=meta)
        await uow.commit()

    def _queue_account_exists(self, uow: UnitOfWork, user: User) -> None:
        base = self._settings.web_base_url.rstrip("/")
        queue_email(
            uow,
            self._box,
            template=EmailTemplate.ACCOUNT_EXISTS,
            to=user.email,
            user_id=user.id,
            context={
                "display_name": user.display_name,
                "sign_in_link": f"{base}/sign-in",
                "reset_link": f"{base}/forgot-password",
            },
        )

    async def verify_email(self, uow: UnitOfWork, *, token: str, meta: RequestMeta) -> None:
        await self._limit("token_ip", meta.ip_address, TOKEN_IP)
        db = uow.session
        row = await tokens.consume(db, token, TokenPurpose.EMAIL_VERIFICATION)
        if row is None:
            raise InvalidTokenError()
        user = await db.get(User, row.user_id)
        if user is not None and user.email_verified_at is None:
            user.email_verified_at = utcnow()
            record(db, AuditType.EMAIL_VERIFIED, meta, actor_user_id=user.id)
        await uow.commit()

    async def resend_verification(self, uow: UnitOfWork, *, user: User) -> None:
        await self._limit("resend_user", str(user.id), RESEND_USER)
        if user.email_verified_at is not None:
            return
        await self.send_verification(uow, user)
        await uow.commit()

    async def send_verification(self, uow: UnitOfWork, user: User) -> None:
        token, row = await tokens.issue(uow.session, user.id, TokenPurpose.EMAIL_VERIFICATION)
        self._queue_verification(uow, user, token, row.id)

    # --- sign-in ---------------------------------------------------------------------------

    async def sign_in(
        self,
        uow: UnitOfWork,
        *,
        email: str,
        password: str,
        meta: RequestMeta,
        previous_token: str | None = None,
    ) -> SignInResult:
        email_key = normalize_email(email)
        await self._limit("sign_in_ip", meta.ip_address, SIGN_IN_IP)
        await self._check_block("sign_in_account", email_key)
        db = uow.session
        user = await self.user_by_email(db, email)
        ok, new_hash = await self._verify_password(password, user.password_hash if user else None)
        if user is None or not ok:
            await self._limiter.record_failure("sign_in_account", email_key, FAILURE_BACKOFF)
            record(
                db,
                AuditType.SIGN_IN_FAILED,
                meta,
                actor_user_id=user.id if user else None,
                details={"reason": "invalid_credentials"},
            )
            await uow.commit()
            raise InvalidCredentialsError()

        await db.refresh(
            user, attribute_names=["suspended_at", "deletion_due"], with_for_update=True
        )
        if user.deletion_due or user.suspended_at:
            raise AccountSuspendedError()
        await self._limiter.clear_failures("sign_in_account", email_key)
        if new_hash is not None:
            user.password_hash = new_hash
        if previous_token:
            await self._sessions.revoke_by_token(db, previous_token)

        if await self._mfa.is_enabled(db, user.id):
            challenge, _ = await tokens.issue(db, user.id, TokenPurpose.MFA_CHALLENGE)
            await uow.commit()
            return SignInResult(status="mfa_required", challenge_token=challenge)

        issued = await self._start_session(uow, user, meta, method="password")
        return SignInResult(status="signed_in", session=issued)

    async def _start_session(
        self,
        uow: UnitOfWork,
        user: User,
        meta: RequestMeta,
        *,
        method: str,
        mfa_method: MfaMethod | None = None,
    ) -> IssuedSession:
        db = uow.session
        org_id = await self._active_organization(db, user)
        issued = await self._sessions.create(
            db, user, meta, organization_id=org_id, mfa_method=mfa_method
        )
        record(
            db,
            AuditType.SIGN_IN_SUCCEEDED,
            meta,
            actor_user_id=user.id,
            details={"method": method, "session_id": str(issued.session.id)},
        )
        await uow.commit()
        return issued

    async def complete_mfa(
        self, uow: UnitOfWork, *, challenge_token: str | None, code: str, meta: RequestMeta
    ) -> IssuedSession:
        db = uow.session
        row = (
            await tokens.find_live(db, challenge_token, TokenPurpose.MFA_CHALLENGE)
            if challenge_token
            else None
        )
        if row is None:
            raise InvalidCredentialsError("The sign-in has expired. Sign in again.")
        user_key = str(row.user_id)
        await self._check_block("mfa_user", user_key)
        check = await self._mfa.verify_code(db, row.user_id, code)
        if not check.ok:
            row.failed_attempts += 1
            if row.failed_attempts >= tokens.MFA_MAX_FAILED_ATTEMPTS:
                row.used_at = utcnow()
            await self._limiter.record_failure("mfa_user", user_key, FAILURE_BACKOFF)
            record(
                db,
                AuditType.SIGN_IN_FAILED,
                meta,
                actor_user_id=row.user_id,
                details={"reason": "mfa_failed"},
            )
            await uow.commit()
            raise InvalidCredentialsError("The code is incorrect.")
        row.used_at = utcnow()
        await self._limiter.clear_failures("mfa_user", user_key)
        user = await db.get(User, row.user_id)
        if user is None or user.deletion_due or user.suspended_at is not None:
            raise InvalidCredentialsError()
        if check.used_recovery_code:
            record(db, AuditType.MFA_RECOVERY_CODE_USED, meta, actor_user_id=user.id)
        return await self._start_session(
            uow, user, meta, method="password+totp", mfa_method=check.method
        )

    async def sign_out(self, uow: UnitOfWork, *, token: str | None, meta: RequestMeta) -> None:
        if not token:
            return
        session = await self._sessions.revoke_by_token(uow.session, token)
        if session is not None:
            record(
                uow.session,
                AuditType.SIGNED_OUT,
                meta,
                actor_user_id=session.user_id,
                details={"session_id": str(session.id)},
            )
        await uow.commit()

    # --- passwords -------------------------------------------------------------------------

    async def request_password_reset(
        self, uow: UnitOfWork, *, email: str, meta: RequestMeta
    ) -> None:
        """Always returns normally (202); only an existing account gets an email."""
        await self._limit("reset_ip", meta.ip_address, RESET_IP)
        await self._limit("reset_email", normalize_email(email), RESET_EMAIL)
        db = uow.session
        user = await self.user_by_email(db, email)
        if user is None or user.deletion_due or user.suspended_at is not None:
            return
        await self.send_reset(uow, user)
        record(db, AuditType.PASSWORD_RESET_REQUESTED, meta, actor_user_id=user.id)
        await uow.commit()

    async def send_reset(self, uow: UnitOfWork, user: User) -> None:
        token, row = await tokens.issue(uow.session, user.id, TokenPurpose.PASSWORD_RESET)
        queue_email(
            uow,
            self._box,
            template=EmailTemplate.PASSWORD_RESET,
            to=user.email,
            user_id=user.id,
            send_key=f"{EmailTemplate.PASSWORD_RESET.value}:{row.id}",
            context={
                "display_name": user.display_name,
                "link": self._link("/reset-password", token),
                "expires_in": "30 minutes",
            },
        )

    async def confirm_password_reset(
        self, uow: UnitOfWork, *, token: str, new_password: str, meta: RequestMeta
    ) -> None:
        await self._limit("token_ip", meta.ip_address, TOKEN_IP)
        db = uow.session
        row = await tokens.find_live(db, token, TokenPurpose.PASSWORD_RESET)
        user = await db.get(User, row.user_id) if row is not None else None
        if row is None or user is None or user.deletion_due or user.suspended_at:
            raise InvalidTokenError()
        problem = check_password(new_password, email=user.email)
        if problem is not None:
            # The token stays valid so the user can try another password.
            raise password_error(problem.type, problem.message, "new_password")
        row.used_at = utcnow()
        user.password_hash = await self._hash_password(new_password)
        if user.email_verified_at is None:
            user.email_verified_at = utcnow()  # the link proved control of the address
        revoked = await self._sessions.revoke_all(db, user.id)
        await self._limiter.clear_failures("sign_in_account", user.email_normalized)
        record(
            db,
            AuditType.PASSWORD_RESET_COMPLETED,
            meta,
            actor_user_id=user.id,
            details={"sessions_revoked": revoked},
        )
        self._queue_password_changed(uow, user)
        await uow.commit()

    async def change_password(
        self,
        uow: UnitOfWork,
        *,
        session: UserSession,
        user: User,
        current_password: str,
        new_password: str,
        meta: RequestMeta,
    ) -> str:
        """Returns the rotated session token."""
        key = str(user.id)
        await self._check_block("password_user", key)
        ok, _ = await self._verify_password(current_password, user.password_hash)
        if not ok:
            await self._limiter.record_failure("password_user", key, FAILURE_BACKOFF)
            raise InvalidCredentialsError("The current password is incorrect.")
        await self._limiter.clear_failures("password_user", key)
        problem = check_password(new_password, email=user.email)
        if problem is not None:
            raise password_error(problem.type, problem.message, "new_password")
        db = uow.session
        user.password_hash = await self._hash_password(new_password)
        revoked = await self._sessions.revoke_all(db, user.id, except_id=session.id)
        token = await self._sessions.rotate(db, session)
        self._sessions.mark_recent_auth(session)
        record(
            db,
            AuditType.PASSWORD_CHANGED,
            meta,
            actor_user_id=user.id,
            details={"sessions_revoked": revoked},
        )
        self._queue_password_changed(uow, user)
        await uow.commit()
        return token

    async def reauthenticate(
        self,
        uow: UnitOfWork,
        *,
        session: UserSession,
        user: User,
        password: str | None,
        code: str | None,
        meta: RequestMeta,
    ) -> str:
        """Returns the rotated session token (ASVS 5.0 V7.2.4: re-authentication rotates)."""
        key = str(user.id)
        await self._check_block("reauth_user", key)
        db = uow.session
        if password is not None:
            ok, _ = await self._verify_password(password, user.password_hash)
            mfa_method = None
        else:
            check = await self._mfa.verify_code(db, user.id, code or "")
            ok, mfa_method = check.ok, check.method
        if not ok:
            await self._limiter.record_failure("reauth_user", key, FAILURE_BACKOFF)
            await uow.commit()
            raise InvalidCredentialsError(
                "The code is incorrect." if password is None else "The password is incorrect."
            )
        await self._limiter.clear_failures("reauth_user", key)
        token = await self._sessions.rotate(db, session)
        if mfa_method is None:
            self._sessions.mark_recent_auth(session)
        else:
            self._sessions.mark_mfa_verified(session, mfa_method)
        if mfa_method is MfaMethod.RECOVERY_CODE:
            record(db, AuditType.MFA_RECOVERY_CODE_USED, meta, actor_user_id=user.id)
        method = "password" if mfa_method is None else mfa_method.value
        record(
            db, AuditType.REAUTHENTICATED, meta, actor_user_id=user.id, details={"method": method}
        )
        await uow.commit()
        return token
