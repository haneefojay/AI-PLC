"""Organisations module: organisations, memberships, roles and invitations, and the ``/v1/me``
answer (docs/specs/organizations.md). This file is its public interface (ADR-0017 rule 2).

It implements identity's hooks: ``create_personal_organization`` (``UserRegisteredHook``) and
``default_organization_id`` (``ActiveOrganizationResolver``).
"""

from aiplc_core.modules.organizations import emails, models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the templates and tables
from aiplc_core.modules.organizations.api import router
from aiplc_core.modules.organizations.authz import (
    Action,
    is_allowed,
    membership_for,
    require,
    require_active,
)
from aiplc_core.modules.organizations.deps import (
    CurrentOrgDep,
    OrganizationsDep,
    OrgContext,
)
from aiplc_core.modules.organizations.emails import EmailTemplate
from aiplc_core.modules.organizations.hooks import MembershipEndedHook
from aiplc_core.modules.organizations.me import router as me_router
from aiplc_core.modules.organizations.models import Membership, Organization, Role
from aiplc_core.modules.organizations.module import OrganizationsModule, build
from aiplc_core.modules.organizations.services.invitations import INVITATION_LIFETIME
from aiplc_core.modules.organizations.services.organizations import (
    create_personal_organization,
    default_organization_id,
)

from . import account as account

__all__ = [
    "INVITATION_LIFETIME",
    "Action",
    "CurrentOrgDep",
    "EmailTemplate",
    "Membership",
    "MembershipEndedHook",
    "OrgContext",
    "Organization",
    "OrganizationsDep",
    "OrganizationsModule",
    "Role",
    "build",
    "create_personal_organization",
    "default_organization_id",
    "is_allowed",
    "me_router",
    "membership_for",
    "require",
    "require_active",
    "router",
]
