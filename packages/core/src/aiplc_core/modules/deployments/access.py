"""The request dependencies that let a person act, at the rig or anywhere (spec section 4)."""

from __future__ import annotations

import hmac
from typing import Annotated

from fastapi import Depends, Request

from aiplc_core.kernel.errors import OffSiteError
from aiplc_core.kernel.http.deps import DbDep, SettingsDep
from aiplc_core.kernel.http.request import came_from
from aiplc_core.modules.deployments.module import DeploymentsModule
from aiplc_core.modules.deployments.roles import require_role
from aiplc_core.modules.identity import AuthContext, AuthDep, IdentityDep, require_recent_mfa
from aiplc_core.modules.organizations import Action, CurrentOrgDep, OrgContext

SITE_PROOF_HEADER = "X-Aiplc-Site-Proof"


def get_deployments(request: Request) -> DeploymentsModule:
    module: DeploymentsModule = request.app.state.modules.deployments
    return module


DeploymentsDep = Annotated[DeploymentsModule, Depends(get_deployments)]


def is_on_site(request: Request, settings: SettingsDep) -> bool:
    """Whether this instance is a site and the request comes from its own machine.

    The web server at the rig says where a request came from and proves with a secret that it is
    the one who says so (``apps/web/site-server.mjs``). Without the proof the answer is no, also for
    a request straight to the API: any proxy on this machine would look like that.
    """
    secret = settings.site_web_secret
    if settings.site_id is None or secret is None:
        return False
    proof = request.headers.get(SITE_PROOF_HEADER, "").encode()
    if not hmac.compare_digest(proof, secret.get_secret_value().encode()):
        return False
    return came_from(request, settings.site_approval_addresses)


IsOnSiteDep = Annotated[bool, Depends(is_on_site)]


def current_site(_auth: AuthDep, on_site: IsOnSiteDep, settings: SettingsDep) -> str:
    """A session comes first: someone without one learns nothing about the site."""
    if not on_site or settings.site_id is None:
        raise OffSiteError()
    return settings.site_id


#: The id of this site, or ``403 off_site``.
SiteDep = Annotated[str, Depends(current_site)]


async def requester(org: CurrentOrgDep, db: DbDep, module: DeploymentsDep) -> OrgContext:
    await require_role(db, module.deployments.role_for, org.membership, Action.REQUEST_DEPLOYMENTS)
    return org


async def stopper(org: CurrentOrgDep, db: DbDep, module: DeploymentsDep) -> OrgContext:
    """For non-staff members: no code, password or confirmation may delay a stop."""
    await require_role(db, module.deployments.role_for, org.membership, Action.STOP_DEPLOYMENTS)
    return org


async def target_manager(
    _site: SiteDep, org: CurrentOrgDep, db: DbDep, module: DeploymentsDep
) -> OrgContext:
    await require_role(db, module.deployments.role_for, org.membership, Action.MANAGE_TARGETS)
    return org


async def approver(
    _site: SiteDep,
    org: CurrentOrgDep,
    auth: AuthDep,
    identity: IdentityDep,
    db: DbDep,
    module: DeploymentsDep,
) -> AuthContext:
    """In this order: at the rig, allowed by the role, and the second factor proved just now."""
    await require_role(db, module.deployments.role_for, org.membership, Action.APPROVE_DEPLOYMENTS)
    return await require_recent_mfa(auth, identity, db)


RequesterDep = Annotated[OrgContext, Depends(requester)]
StopperDep = Annotated[OrgContext, Depends(stopper)]
TargetManagerDep = Annotated[OrgContext, Depends(target_manager)]
ApproverDep = Annotated[AuthContext, Depends(approver)]
