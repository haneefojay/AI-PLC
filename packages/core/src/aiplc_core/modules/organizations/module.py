"""Build the organisations module: its services, wired to the kernel."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.modules.organizations.hooks import MembershipEndedHook, no_membership_ended_hook
from aiplc_core.modules.organizations.services.invitations import InvitationService
from aiplc_core.modules.organizations.services.memberships import MembershipService
from aiplc_core.modules.organizations.services.organizations import OrganizationService


@dataclass(frozen=True)
class OrganizationsModule:
    organizations: OrganizationService
    memberships: MembershipService
    invitations: InvitationService


def build(
    kernel: Kernel, *, on_membership_ended: MembershipEndedHook = no_membership_ended_hook
) -> OrganizationsModule:
    return OrganizationsModule(
        organizations=OrganizationService(),
        memberships=MembershipService(on_membership_ended),
        invitations=InvitationService(kernel.settings, limiter=kernel.limiter, box=kernel.box),
    )
