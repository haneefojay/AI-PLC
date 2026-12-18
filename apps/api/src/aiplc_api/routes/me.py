"""``auth.v1`` §7.7: the current user, their memberships and the active organisation."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Response
from pydantic import BaseModel, StringConstraints
from sqlalchemy import select

from aiplc_core.authz import membership_for
from aiplc_core.db.models import Membership, Organization, Role
from aiplc_core.kernel.http.deps import DbDep, SettingsDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.modules.identity import (
    AuthDep,
    IdentityDep,
    SessionService,
    User,
    UserSession,
    set_display_name,
    set_session_cookie,
    switch_organization,
)
from aiplc_core.tenancy import default_organization_id

router = APIRouter(prefix="/v1/me", tags=["me"])


class UserInfo(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    email_verified: bool
    mfa_enabled: bool
    created_at: datetime


class OrganizationRef(BaseModel):
    id: uuid.UUID
    name: str
    personal: bool


class MembershipInfo(BaseModel):
    organization: OrganizationRef
    role: Role


class Me(BaseModel):
    user: UserInfo
    active_organization_id: uuid.UUID | None
    memberships: list[MembershipInfo]
    recent_auth_expires_at: datetime | None


class MeUpdate(BaseModel):
    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ]


class ActiveOrganization(BaseModel):
    organization_id: uuid.UUID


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
    return Me(
        user=UserInfo(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            email_verified=user.email_verified_at is not None,
            mfa_enabled=await identity.mfa.is_enabled(db, user.id),
            created_at=user.created_at,
        ),
        active_organization_id=active,
        memberships=memberships,
        recent_auth_expires_at=SessionService.recent_auth_expires_at(session),
    )


@router.get("", responses=responses_for(401))
async def get_me(auth: AuthDep, identity: IdentityDep, db: DbDep) -> Me:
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
