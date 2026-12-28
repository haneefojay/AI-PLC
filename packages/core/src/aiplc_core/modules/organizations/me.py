"""``auth.v1`` §7.7: the current user, their memberships and the active organisation.

Served by the organisations module: the answer is mostly memberships, and identity cannot
import organisations (ADR-0017 rule 4).
"""

from __future__ import annotations

from fastapi import APIRouter, Response
from sqlalchemy import select

from aiplc_core.kernel.http.deps import DbDep, SettingsDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.modules.identity import (
    AuthDep,
    IdentityDep,
    SessionDep,
    SessionService,
    User,
    UserSession,
    policy_status,
    set_display_name,
    set_session_cookie,
    switch_organization,
)
from aiplc_core.modules.organizations.authz import membership_for
from aiplc_core.modules.organizations.models import Membership, Organization
from aiplc_core.modules.organizations.schemas import (
    ActiveOrganization,
    Me,
    MembershipInfo,
    MeUpdate,
    OrganizationRef,
    UserInfo,
)
from aiplc_core.modules.organizations.services.organizations import default_organization_id

router = APIRouter(prefix="/v1/me", tags=["me"])


async def build_me(db: DbDep, identity: IdentityDep, user: User, session: UserSession) -> Me:
    rows = (
        await db.execute(
            select(Membership, Organization)
            .join(Organization, Organization.id == Membership.organization_id)
            .where(Membership.user_id == user.id)
            .order_by(Organization.personal.desc(), Organization.name)
        )
    ).all()
    memberships = [
        MembershipInfo(
            organization=OrganizationRef(id=org.id, name=org.name, personal=org.personal),
            role=membership.role,
        )
        for membership, org in rows
    ]
    active = session.active_organization_id
    if active not in {m.organization.id for m in memberships}:
        active = await default_organization_id(db, user)
    role = await identity.role_for(db, user.id)
    enabled = await identity.mfa.is_enabled(db, user.id)
    read, write = SessionService.admin_deadlines(session) if role and enabled else (None, None)
    return Me(
        policy=await policy_status(db, user.id),
        platform_role=role,
        admin_read_expires_at=read,
        admin_write_expires_at=write,
        user=UserInfo(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            email_verified=user.email_verified_at is not None,
            mfa_enabled=enabled,
            created_at=user.created_at,
        ),
        active_organization_id=active,
        memberships=memberships,
        recent_auth_expires_at=SessionService.recent_auth_expires_at(session),
        recent_mfa_expires_at=SessionService.recent_mfa_expires_at(session),
    )


@router.get("", responses=responses_for(401))
async def get_me(auth: SessionDep, identity: IdentityDep, db: DbDep) -> Me:
    return await build_me(db, identity, auth.user, auth.session)


@router.patch("", responses=responses_for(401, 422))
async def update_me(body: MeUpdate, auth: AuthDep, identity: IdentityDep, db: DbDep) -> Me:
    set_display_name(auth.user, body.display_name)
    await db.commit()
    return await build_me(db, identity, auth.user, auth.session)


@router.put("/active-organization", responses=responses_for(401, 404, 422))
async def set_active_organization(
    body: ActiveOrganization,
    auth: AuthDep,
    response: Response,
    identity: IdentityDep,
    settings: SettingsDep,
    db: DbDep,
) -> Me:
    """Switch organisation. The session gets a new token (a privilege change)."""
    await membership_for(db, auth.user.id, body.organization_id)
    switch_organization(auth.session, auth.user, body.organization_id)
    token = await identity.sessions.rotate(db, auth.session)
    await db.commit()
    set_session_cookie(response, settings, token, auth.session.absolute_expires_at)
    return await build_me(db, identity, auth.user, auth.session)
