"""Deployment permissions are independent of platform permissions (deploy.v1 section 4)."""

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ForbiddenError
from aiplc_core.modules.identity import PlatformRoleResolver
from aiplc_core.modules.organizations import Action, Membership, require, require_active


async def require_role(
    db: AsyncSession, role_for: PlatformRoleResolver, membership: Membership, action: Action
) -> None:
    require(membership, action)
    if action != Action.STOP_DEPLOYMENTS:
        await require_active(db, membership.organization_id)
    if await role_for(db, membership.user_id) is not None:
        raise ForbiddenError("Use a separate account without a platform role at the rig.")
