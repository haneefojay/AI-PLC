"""Safe projection of the append-only log. Never expose raw metadata."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.pagination import Page, decode_cursor, page_of

from .models import AuditEvent
from .staff import StaffActor, StaffEvent


class AuditItem(BaseModel):
    id: UUID
    event_type: str
    occurred_at: datetime
    actor_user_id: UUID | None
    subject_user_id: UUID | None
    organization_id: UUID | None
    reason: str | None
    os_user: str | None
    search: str | None
    target: str | None


async def search(
    db: AsyncSession,
    actor: StaffActor,
    limit: int,
    cursor: str | None,
    event_type: str | None = None,
    user_id: UUID | None = None,
    organization_id: UUID | None = None,
    *,
    embedded: bool = False,
) -> Page[AuditItem]:
    actor.check()
    stmt = select(AuditEvent)
    if event_type:
        stmt = stmt.where(AuditEvent.event_type == event_type)
    if organization_id:
        stmt = stmt.where(AuditEvent.organization_id == organization_id)
    if user_id:
        stmt = stmt.where(
            (AuditEvent.actor_user_id == user_id) | (AuditEvent.subject_user_id == user_id)
        )
    if after := decode_cursor(cursor):
        stmt = stmt.where(AuditEvent.id < after)
    rows = await db.scalars(stmt.order_by(AuditEvent.id.desc()).limit(limit + 1))
    if not embedded and (user_id or organization_id or event_type):
        actor.log(
            db,
            StaffEvent.VIEW,
            user=user_id,
            org=organization_id,
            search=f"audit {event_type or ''}",
        )
    items: list[AuditItem] = []
    for r in rows:
        safe = r.details if r.event_type.startswith("admin.") else {}
        items.append(
            AuditItem(
                id=r.id,
                event_type=r.event_type,
                occurred_at=r.occurred_at,
                actor_user_id=r.actor_user_id,
                subject_user_id=r.subject_user_id,
                organization_id=r.organization_id,
                reason=safe.get("reason"),
                os_user=safe.get("os_user"),
                search=safe.get("search"),
                target=safe.get("target"),
            )
        )
    return page_of(items, limit, lambda x: x.id)
