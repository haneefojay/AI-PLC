"""Read-only status metadata. No target profiles or approval material."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.pagination import Page, decode_cursor, page_of
from aiplc_core.modules.audit import StaffActor

from .models import Deployment, Target, TargetState


class TargetItem(BaseModel):
    id: UUID
    organization_id: UUID
    site_id: str
    runtime: str | None
    board: str | None
    program_status: str | None
    checked_at: datetime | None


class DeploymentItem(BaseModel):
    id: UUID
    target_id: UUID
    organization_id: UUID
    requested_at: datetime
    status: str


class Fleet(BaseModel):
    targets: Page[TargetItem]
    deployments: Page[DeploymentItem]


async def counts(db: AsyncSession, actor: StaffActor, org: UUID | None = None) -> dict[str, int]:
    actor.check()
    stmt = select(Deployment.status, func.count()).group_by(Deployment.status)
    if org:
        stmt = stmt.where(Deployment.organization_id == org)
    return {s: n for s, n in await db.execute(stmt)}


async def listing(
    db: AsyncSession, actor: StaffActor, limit: int, cursor: str | None, target_cursor: str | None
) -> Fleet:
    actor.check()
    targets = select(Target, TargetState).outerjoin(TargetState)
    deployments = select(Deployment)
    if after := decode_cursor(cursor):
        deployments = deployments.where(Deployment.id < after)
    if after := decode_cursor(target_cursor):
        targets = targets.where(Target.id < after)
    rows = await db.execute(targets.order_by(Target.id.desc()).limit(limit + 1))
    ds = await db.scalars(deployments.order_by(Deployment.id.desc()).limit(limit + 1))
    return Fleet(
        targets=page_of(
            [
                TargetItem(
                    id=t.id,
                    organization_id=t.organization_id,
                    site_id=t.site_id,
                    runtime=s.runtime if s else None,
                    board=s.board if s else None,
                    program_status=s.program if s else None,
                    checked_at=s.checked_at if s else None,
                )
                for t, s in rows
            ],
            limit,
            lambda x: x.id,
        ),
        deployments=page_of(
            [DeploymentItem.model_validate(d, from_attributes=True) for d in ds],
            limit,
            lambda x: x.id,
        ),
    )
