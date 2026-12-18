"""``organizations.v1``: organisations, members and invitations.

Contract: docs/specs/organizations.md. Not a member: 404. Member without the role: 403.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, EmailStr, Field, StringConstraints

from aiplc_api.deps import ServicesDep
from aiplc_core.authz import membership_for
from aiplc_core.db.models import Invitation, Membership, Organization, Role
from aiplc_core.kernel.http.deps import DbDep, MetaDep, UowDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.pagination import DEFAULT_LIMIT, MAX_LIMIT
from aiplc_core.modules.identity import CurrentUserDep, User, VerifiedUserDep

router = APIRouter(tags=["organizations"])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]
Cursor = Annotated[str | None, Query(max_length=64)]


class OrganizationOut(BaseModel):
    id: uuid.UUID
    name: str
    personal: bool
    role: Role = Field(description="The caller's role.")
    created_at: datetime


class OrganizationCreate(BaseModel):
    name: Name


class OrganizationUpdate(BaseModel):
    name: Name


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str
    display_name: str
    role: Role
    joined_at: datetime


class MemberPage(BaseModel):
    items: list[MemberOut]
    next_cursor: str | None


class RoleUpdate(BaseModel):
    role: Role


class InvitationCreate(BaseModel):
    email: EmailStr = Field(max_length=320)
    role: Role = Role.MEMBER


class InvitationOut(BaseModel):
    id: uuid.UUID
    email: str
    role: Role
    invited_by_user_id: uuid.UUID | None
    created_at: datetime
    expires_at: datetime


class InvitationPage(BaseModel):
    items: list[InvitationOut]
    next_cursor: str | None


class InvitationAccept(BaseModel):
    token: Annotated[str, StringConstraints(min_length=1, max_length=256)]


def _org(org: Organization, membership: Membership) -> OrganizationOut:
    return OrganizationOut(
        id=org.id,
        name=org.name,
        personal=org.personal,
        role=membership.role,
        created_at=org.created_at,
    )


def _member(membership: Membership, user: User) -> MemberOut:
    return MemberOut(
        user_id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=membership.role,
        joined_at=membership.created_at,
    )


def _invitation(invitation: Invitation) -> InvitationOut:
    return InvitationOut(
        id=invitation.id,
        email=invitation.email,
        role=invitation.role,
        invited_by_user_id=invitation.invited_by_user_id,
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
    )


@router.post(
    "/v1/organizations", status_code=status.HTTP_201_CREATED, responses=responses_for(401, 403, 422)
)
async def create_organization(
    body: OrganizationCreate,
    user: VerifiedUserDep,
    services: ServicesDep,
    uow: UowDep,
    meta: MetaDep,
) -> OrganizationOut:
    org, membership = await services.organizations.create_team(
        uow, user=user, name=body.name, meta=meta
    )
    return _org(org, membership)


@router.get("/v1/organizations/{organization_id}", responses=responses_for(401, 404))
async def get_organization(
    organization_id: uuid.UUID, user: CurrentUserDep, db: DbDep
) -> OrganizationOut:
    org, membership = await membership_for(db, user.id, organization_id)
    return _org(org, membership)


@router.patch(
    "/v1/organizations/{organization_id}", responses=responses_for(401, 403, 404, 409, 422)
)
async def rename_organization(
    organization_id: uuid.UUID,
    body: OrganizationUpdate,
    user: CurrentUserDep,
    services: ServicesDep,
    uow: UowDep,
    meta: MetaDep,
) -> OrganizationOut:
    org, membership = await services.organizations.rename(
        uow, user=user, organization_id=organization_id, name=body.name, meta=meta
    )
    return _org(org, membership)


@router.get("/v1/organizations/{organization_id}/members", responses=responses_for(401, 404, 422))
async def list_members(
    organization_id: uuid.UUID,
    user: CurrentUserDep,
    services: ServicesDep,
    db: DbDep,
    limit: Limit = DEFAULT_LIMIT,
    cursor: Cursor = None,
) -> MemberPage:
    page = await services.memberships.list_members(
        db, user=user, organization_id=organization_id, limit=limit, cursor=cursor
    )
    return MemberPage(items=[_member(m, u) for m, u in page.items], next_cursor=page.next_cursor)


@router.patch(
    "/v1/organizations/{organization_id}/members/{user_id}",
    responses=responses_for(401, 403, 404, 409, 422),
)
async def change_member_role(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    body: RoleUpdate,
    user: CurrentUserDep,
    services: ServicesDep,
    uow: UowDep,
    meta: MetaDep,
) -> MemberOut:
    membership, member = await services.memberships.change_role(
        uow,
        actor=user,
        organization_id=organization_id,
        target_user_id=user_id,
        role=body.role,
        meta=meta,
    )
    return _member(membership, member)


@router.delete(
    "/v1/organizations/{organization_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(401, 403, 404, 409),
)
async def remove_member(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    user: CurrentUserDep,
    services: ServicesDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    """Remove a member, or leave when ``user_id`` is your own."""
    await services.memberships.remove(
        uow, actor=user, organization_id=organization_id, target_user_id=user_id, meta=meta
    )


@router.post(
    "/v1/organizations/{organization_id}/invitations",
    status_code=status.HTTP_201_CREATED,
    responses=responses_for(401, 403, 404, 409, 422, 429),
)
async def create_invitation(
    organization_id: uuid.UUID,
    body: InvitationCreate,
    user: CurrentUserDep,
    services: ServicesDep,
    uow: UowDep,
    meta: MetaDep,
) -> InvitationOut:
    invitation = await services.invitations.create(
        uow,
        actor=user,
        organization_id=organization_id,
        email=str(body.email),
        role=body.role,
        meta=meta,
    )
    return _invitation(invitation)


@router.get(
    "/v1/organizations/{organization_id}/invitations", responses=responses_for(401, 403, 404, 422)
)
async def list_invitations(
    organization_id: uuid.UUID,
    user: CurrentUserDep,
    services: ServicesDep,
    db: DbDep,
    limit: Limit = DEFAULT_LIMIT,
    cursor: Cursor = None,
) -> InvitationPage:
    page = await services.invitations.list_pending(
        db, actor=user, organization_id=organization_id, limit=limit, cursor=cursor
    )
    return InvitationPage(items=[_invitation(i) for i in page.items], next_cursor=page.next_cursor)


@router.delete(
    "/v1/organizations/{organization_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=responses_for(401, 403, 404),
)
async def revoke_invitation(
    organization_id: uuid.UUID,
    invitation_id: uuid.UUID,
    user: CurrentUserDep,
    services: ServicesDep,
    uow: UowDep,
    meta: MetaDep,
) -> None:
    await services.invitations.revoke(
        uow, actor=user, organization_id=organization_id, invitation_id=invitation_id, meta=meta
    )


@router.post("/v1/invitations/accept", responses=responses_for(400, 401, 403, 422, 429))
async def accept_invitation(
    body: InvitationAccept, user: CurrentUserDep, services: ServicesDep, uow: UowDep, meta: MetaDep
) -> OrganizationOut:
    org, membership = await services.invitations.accept(uow, user=user, token=body.token, meta=meta)
    return _org(org, membership)
