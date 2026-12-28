"""Identity module: users, external identities, sessions, tokens, passwords, MFA and recovery
codes (docs/specs/auth.md). This file is its public interface (ADR-0017 rule 2).
"""

from aiplc_core.modules.identity import emails, models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the templates and tables
from aiplc_core.modules.identity.api import router
from aiplc_core.modules.identity.cookies import set_session_cookie
from aiplc_core.modules.identity.deps import (
    AuthContext,
    AuthDep,
    CurrentUserDep,
    IdentityDep,
    OptionalUserDep,
    RecentAuthDep,
    RecentMfaDep,
    SessionDep,
    VerifiedUserDep,
    require_policy,
    require_recent_mfa,
)
from aiplc_core.modules.identity.emails import EmailTemplate
from aiplc_core.modules.identity.hooks import (
    ActiveOrganizationResolver,
    PlatformRole,
    PlatformRoleResolver,
    UserRegisteredHook,
)
from aiplc_core.modules.identity.models import User, UserSession
from aiplc_core.modules.identity.module import IdentityModule, build
from aiplc_core.modules.identity.services.accounts import normalize_email
from aiplc_core.modules.identity.services.passwords import PasswordHasher, check_password
from aiplc_core.modules.identity.services.recovery import complete_mfa_reset, monitor_recovery
from aiplc_core.modules.identity.services.sessions import SessionService
from aiplc_core.modules.identity.services.users import (
    clear_active_organization,
    get_user,
    set_display_name,
    set_session_organization,
    switch_organization,
    user_id_by_email,
    users_by_ids,
)

from . import data_api as data_api
from .services.data import (
    AccountDataService,
    PolicyStatus,
    monitor_deletions,
    pending_ids,
    policy_status,
    require_release_policies,
)

__all__ = [
    "AccountDataService",
    "ActiveOrganizationResolver",
    "AuthContext",
    "AuthDep",
    "CurrentUserDep",
    "EmailTemplate",
    "IdentityDep",
    "IdentityModule",
    "OptionalUserDep",
    "PasswordHasher",
    "PlatformRole",
    "PlatformRoleResolver",
    "PolicyStatus",
    "RecentAuthDep",
    "RecentMfaDep",
    "SessionDep",
    "SessionService",
    "User",
    "UserRegisteredHook",
    "UserSession",
    "VerifiedUserDep",
    "build",
    "check_password",
    "clear_active_organization",
    "complete_mfa_reset",
    "get_user",
    "monitor_deletions",
    "monitor_recovery",
    "normalize_email",
    "pending_ids",
    "policy_status",
    "require_policy",
    "require_recent_mfa",
    "require_release_policies",
    "router",
    "set_display_name",
    "set_session_cookie",
    "set_session_organization",
    "switch_organization",
    "user_id_by_email",
    "users_by_ids",
]
