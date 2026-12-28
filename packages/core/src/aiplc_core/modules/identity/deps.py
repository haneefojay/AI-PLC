"""Identity's request dependencies: the current session and user.

``CurrentUserDep`` and friends answer ``401 unauthorized`` without a live session.
``VerifiedUserDep`` adds ``403 email_not_verified``; ``RecentAuthDep`` adds
``403 reauthentication_required``, and ``RecentMfaDep`` needs the second factor itself
(docs/specs/auth.md §7.4).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

import structlog
from fastapi import Depends, Request

from aiplc_core.kernel.errors import (
    EmailNotVerifiedError,
    MfaRequiredError,
    MfaSetupRequiredError,
    PolicyAcceptanceRequiredError,
    ReauthenticationRequiredError,
    UnauthorizedError,
)
from aiplc_core.kernel.http.deps import DbDep, SettingsDep
from aiplc_core.modules.identity.models import User, UserSession
from aiplc_core.modules.identity.module import IdentityModule
from aiplc_core.modules.identity.services.data import policy_status
from aiplc_core.modules.identity.services.sessions import SessionService


def get_identity(request: Request) -> IdentityModule:
    identity: IdentityModule = request.app.state.modules.identity
    return identity


IdentityDep = Annotated[IdentityModule, Depends(get_identity)]


SESSION_ENDED = "Sign in to continue."


@dataclass(frozen=True)
class AuthContext:
    session: UserSession
    user: User


async def get_auth(
    request: Request, identity: IdentityDep, settings: SettingsDep, db: DbDep
) -> AuthContext:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise UnauthorizedError(SESSION_ENDED)
    resolved = await identity.sessions.resolve(db, token)
    if resolved is None:
        raise UnauthorizedError(SESSION_ENDED)
    session, user = resolved
    # Every later log line of this request names the user (cleared by RequestIdMiddleware).
    structlog.contextvars.bind_contextvars(user_id=str(user.id))
    return AuthContext(session=session, user=user)


SessionDep = Annotated[AuthContext, Depends(get_auth)]


async def require_policy(auth: SessionDep, db: DbDep) -> AuthContext:
    if (await policy_status(db, auth.user.id)).accepted_at is None:
        raise PolicyAcceptanceRequiredError()
    return auth


AuthDep = Annotated[AuthContext, Depends(require_policy)]


def get_current_user(auth: AuthDep) -> User:
    return auth.user


CurrentUserDep = Annotated[User, Depends(get_current_user)]


async def get_optional_user(
    request: Request, identity: IdentityDep, settings: SettingsDep, db: DbDep
) -> User | None:
    """The signed-in user, or ``None`` (no error) when there is no live session."""
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return None
    resolved = await identity.sessions.resolve(db, token)
    if not resolved:
        return None
    await require_policy(AuthContext(*resolved), db)
    return resolved[1]


OptionalUserDep = Annotated[User | None, Depends(get_optional_user)]


def get_verified_user(user: CurrentUserDep) -> User:
    if user.email_verified_at is None:
        raise EmailNotVerifiedError()
    return user


VerifiedUserDep = Annotated[User, Depends(get_verified_user)]


def require_recent_auth(auth: SessionDep) -> AuthContext:
    if SessionService.recent_auth_expires_at(auth.session) is None:
        raise ReauthenticationRequiredError()
    return auth


RecentAuthDep = Annotated[AuthContext, Depends(require_recent_auth)]


async def require_recent_mfa(auth: SessionDep, identity: IdentityDep, db: DbDep) -> AuthContext:
    """A TOTP or recovery code entered on this session in the last 10 minutes, never a password."""
    if not await identity.mfa.is_enabled(db, auth.user.id):
        raise MfaSetupRequiredError()
    if SessionService.recent_mfa_expires_at(auth.session) is None:
        raise MfaRequiredError()
    return auth


RecentMfaDep = Annotated[AuthContext, Depends(require_recent_mfa)]


async def require_recent_auth_or_mfa(
    auth: SessionDep, identity: IdentityDep, db: DbDep
) -> AuthContext:
    """For changing the second factor: the factor itself while there is one, so that a password
    alone can neither replace it nor get new recovery codes. Else a recent authentication."""
    if await identity.mfa.is_enabled(db, auth.user.id):
        return await require_recent_mfa(auth, identity, db)
    return require_recent_auth(auth)


FactorChangeDep = Annotated[AuthContext, Depends(require_recent_auth_or_mfa)]
