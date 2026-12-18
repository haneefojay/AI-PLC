"""Request dependencies of the features that have not moved to a module yet: services and the
active organisation."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request

from aiplc_api.services import Services
from aiplc_core.authz import membership_for
from aiplc_core.db.models import Membership, Organization
from aiplc_core.kernel.errors import ConflictError, NotFoundError
from aiplc_core.kernel.http.deps import DbDep
from aiplc_core.modules.identity import AuthDep, User, set_session_organization
from aiplc_core.tenancy import default_organization_id


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services


ServicesDep = Annotated[Services, Depends(get_services)]


@dataclass(frozen=True)
class OrgContext:
    organization: Organization
    membership: Membership
    user: User


async def get_current_org(auth: AuthDep, db: DbDep) -> OrgContext:
    """The session's active organisation; falls back to the user's default if it is gone."""
    session, user = auth.session, auth.user
    if session.active_organization_id is not None:
        try:
            organization, membership = await membership_for(
                db, user.id, session.active_organization_id
            )
            return OrgContext(organization, membership, user)
        except NotFoundError:
            pass
    fallback = await default_organization_id(db, user)
    if fallback is None:
        raise ConflictError("You do not belong to any organisation.")
    organization, membership = await membership_for(db, user.id, fallback)
    set_session_organization(session, fallback)
    await db.commit()
    return OrgContext(organization, membership, user)


CurrentOrgDep = Annotated[OrgContext, Depends(get_current_org)]
