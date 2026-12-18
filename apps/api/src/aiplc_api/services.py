"""The API's long-lived services that have not moved to a module yet."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.projects import ProjectService
from aiplc_core.tenancy import InvitationService, MembershipService, OrganizationService


@dataclass
class Services:
    organizations: OrganizationService
    memberships: MembershipService
    invitations: InvitationService
    projects: ProjectService


def build_services(kernel: Kernel) -> Services:
    return Services(
        organizations=OrganizationService(),
        memberships=MembershipService(),
        invitations=InvitationService(kernel.settings, limiter=kernel.limiter, box=kernel.box),
        projects=ProjectService(),
    )
