"""The API's long-lived services, built once per application on top of the kernel."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.identity.accounts import AccountService
from aiplc_core.identity.mfa import MfaService
from aiplc_core.identity.passwords import PasswordHasher
from aiplc_core.identity.sessions import SessionService
from aiplc_core.kernel.app import Kernel
from aiplc_core.projects import ProjectService
from aiplc_core.tenancy import InvitationService, MembershipService, OrganizationService


@dataclass
class Services:
    sessions: SessionService
    mfa: MfaService
    accounts: AccountService
    organizations: OrganizationService
    memberships: MembershipService
    invitations: InvitationService
    projects: ProjectService


def build_services(kernel: Kernel) -> Services:
    settings = kernel.settings
    sessions = SessionService(settings)
    hasher = PasswordHasher()
    mfa = MfaService(kernel.box, hasher=hasher)
    return Services(
        sessions=sessions,
        mfa=mfa,
        accounts=AccountService(
            settings,
            hasher=hasher,
            sessions=sessions,
            mfa=mfa,
            limiter=kernel.limiter,
            box=kernel.box,
        ),
        organizations=OrganizationService(),
        memberships=MembershipService(),
        invitations=InvitationService(settings, limiter=kernel.limiter, box=kernel.box),
        projects=ProjectService(),
    )
