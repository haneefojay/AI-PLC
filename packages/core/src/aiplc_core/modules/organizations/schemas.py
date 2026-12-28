"""Request and response bodies of ``organizations.v1`` and of ``auth.v1`` §7.7 (``/v1/me``).

Class names are the OpenAPI component names: renaming one changes the published contract.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import Query
from pydantic import BaseModel, EmailStr, Field, StringConstraints

from aiplc_core.kernel.pagination import MAX_LIMIT
from aiplc_core.modules.identity import PlatformRole, PolicyStatus
from aiplc_core.modules.organizations.models import Role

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


# --- /v1/me ---------------------------------------------------------------------------------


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
    policy: PolicyStatus
    platform_role: PlatformRole | None
    admin_read_expires_at: datetime | None
    admin_write_expires_at: datetime | None
    user: UserInfo
    active_organization_id: uuid.UUID | None
    memberships: list[MembershipInfo]
    recent_auth_expires_at: datetime | None
    recent_mfa_expires_at: datetime | None


class MeUpdate(BaseModel):
    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ]


class ActiveOrganization(BaseModel):
    organization_id: uuid.UUID
