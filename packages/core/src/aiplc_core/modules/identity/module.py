"""Build the identity module: its services, wired to the kernel and to the hooks it calls."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.modules.identity.hooks import (
    ActiveOrganizationResolver,
    PlatformRoleResolver,
    UserRegisteredHook,
    no_active_organization,
    no_registration_hook,
)
from aiplc_core.modules.identity.services.accounts import AccountService
from aiplc_core.modules.identity.services.mfa import MfaService
from aiplc_core.modules.identity.services.passwords import PasswordHasher
from aiplc_core.modules.identity.services.sessions import SessionService


@dataclass(frozen=True)
class IdentityModule:
    role_for: PlatformRoleResolver
    sessions: SessionService
    mfa: MfaService
    accounts: AccountService


def build(
    kernel: Kernel,
    *,
    role_for: PlatformRoleResolver,
    on_registered: UserRegisteredHook = no_registration_hook,
    active_organization: ActiveOrganizationResolver = no_active_organization,
) -> IdentityModule:
    settings = kernel.settings
    sessions = SessionService(settings)
    hasher = PasswordHasher()
    mfa = MfaService(kernel.box, hasher=hasher)
    accounts = AccountService(
        settings,
        hasher=hasher,
        sessions=sessions,
        mfa=mfa,
        limiter=kernel.limiter,
        box=kernel.box,
        on_registered=on_registered,
        active_organization=active_organization,
    )
    return IdentityModule(role_for=role_for, sessions=sessions, mfa=mfa, accounts=accounts)
