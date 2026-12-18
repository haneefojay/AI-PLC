"""Request dependencies: database session, unit of work, current session, user and organisation.

``CurrentUserDep`` and friends answer ``401 unauthorized`` without a live session.
``VerifiedUserDep`` adds ``403 email_not_verified``; ``RecentAuthDep`` adds
``403 reauthentication_required`` (docs/specs/auth.md §7.4).
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from dataclasses import dataclass
from typing import Annotated

import structlog
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_api.security import client_ip
from aiplc_api.services import Services
from aiplc_core.authz import membership_for
from aiplc_core.config import Settings
from aiplc_core.db.models import Membership, Organization, User, UserSession
from aiplc_core.errors import (
    ConflictError,
    EmailNotVerifiedError,
    NotFoundError,
    ReauthenticationRequiredError,
    UnauthorizedError,
)
from aiplc_core.identity.accounts import AccountService
from aiplc_core.identity.audit import RequestMeta
from aiplc_core.identity.sessions import SessionService
from aiplc_core.uow import UnitOfWork

SESSION_ENDED = "Sign in to continue."


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services


ServicesDep = Annotated[Services, Depends(get_services)]


def get_app_settings(services: ServicesDep) -> Settings:
    return services.settings


SettingsDep = Annotated[Settings, Depends(get_app_settings)]


async def get_db(services: ServicesDep) -> AsyncGenerator[AsyncSession]:
    async with services.session_factory() as session:
        yield session


DbDep = Annotated[AsyncSession, Depends(get_db)]


def get_uow(services: ServicesDep, db: DbDep) -> UnitOfWork:
    return UnitOfWork(db, services.queue)


UowDep = Annotated[UnitOfWork, Depends(get_uow)]


def get_request_meta(request: Request, settings: SettingsDep) -> RequestMeta:
    return RequestMeta(
        ip_address=client_ip(request, settings.trusted_proxies),
        user_agent=request.headers.get("user-agent"),
    )


MetaDep = Annotated[RequestMeta, Depends(get_request_meta)]


@dataclass(frozen=True)
class AuthContext:
    session: UserSession
    user: User


async def get_auth(request: Request, services: ServicesDep, db: DbDep) -> AuthContext:
    token = request.cookies.get(services.settings.session_cookie_name)
    if not token:
        raise UnauthorizedError(SESSION_ENDED)
    resolved = await services.sessions.resolve(db, token)
    if resolved is None:
        raise UnauthorizedError(SESSION_ENDED)
    session, user = resolved
    # Every later log line of this request names the user (cleared by RequestIdMiddleware).
    structlog.contextvars.bind_contextvars(user_id=str(user.id))
    return AuthContext(session=session, user=user)


AuthDep = Annotated[AuthContext, Depends(get_auth)]


def get_current_user(auth: AuthDep) -> User:
    return auth.user


CurrentUserDep = Annotated[User, Depends(get_current_user)]


async def get_optional_user(request: Request, services: ServicesDep, db: DbDep) -> User | None:
    """The signed-in user, or ``None`` (no error) when there is no live session."""
    token = request.cookies.get(services.settings.session_cookie_name)
    if not token:
        return None
    resolved = await services.sessions.resolve(db, token)
    return resolved[1] if resolved else None


OptionalUserDep = Annotated[User | None, Depends(get_optional_user)]


def get_verified_user(user: CurrentUserDep) -> User:
    if user.email_verified_at is None:
        raise EmailNotVerifiedError()
    return user


VerifiedUserDep = Annotated[User, Depends(get_verified_user)]


def require_recent_auth(auth: AuthDep) -> AuthContext:
    if SessionService.recent_auth_expires_at(auth.session) is None:
        raise ReauthenticationRequiredError()
    return auth


RecentAuthDep = Annotated[AuthContext, Depends(require_recent_auth)]


@dataclass(frozen=True)
class OrgContext:
    organization: Organization
    membership: Membership
    user: User


async def get_current_org(auth: AuthDep, db: DbDep) -> OrgContext:
    """The session's active organisation; falls back to the user's default if it is gone."""
    session, user = auth.session, auth.user
    if session.active_organization_id is not None:
        try:
            organization, membership = await membership_for(
                db, user.id, session.active_organization_id
            )
            return OrgContext(organization, membership, user)
        except NotFoundError:
            pass
    fallback = await AccountService.default_organization_id(db, user)
    if fallback is None:
        raise ConflictError("You do not belong to any organisation.")
    organization, membership = await membership_for(db, user.id, fallback)
    session.active_organization_id = fallback
    await db.commit()
    return OrgContext(organization, membership, user)


CurrentOrgDep = Annotated[OrgContext, Depends(get_current_org)]
