"""Join metadata returned by the owning modules."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.modules.agent import platform as agent
from aiplc_core.modules.audit import platform as audit
from aiplc_core.modules.deployments import platform as deployments
from aiplc_core.modules.identity import platform as accounts
from aiplc_core.modules.identity import users_by_ids
from aiplc_core.modules.organizations import platform as orgs
from aiplc_core.modules.projects import platform as projects
from aiplc_core.modules.runs import platform as runs
from aiplc_core.modules.usage import LimitScope
from aiplc_core.modules.usage import platform as usage

from .staff import Access


class Switches(BaseModel):
    ai_paused: bool
    runs_paused: bool


class Overview(BaseModel):
    users: accounts.UserCounts
    organizations: int
    projects: int
    runs_today: dict[str, int]
    runs_month: dict[str, int]
    queue_depth: int
    oldest_queued_at: datetime | None
    worker_available: bool
    sandbox_available: bool
    budget: usage.BudgetInfo
    runs_paused: bool
    deployments: dict[str, int]


class UserDetail(accounts.Profile):
    memberships: list[orgs.StaffMembership]
    overrides: dict[str, int]
    month_usd: float
    recent_audit: list[audit.AuditItem]


class Member(orgs.StaffMembership):
    email: str


class OrgDetail(orgs.OrgItem):
    members: list[Member]
    projects: int
    runs: dict[str, int]
    deployments: dict[str, int]
    overrides: dict[str, int]
    month_usd: float


class RunDetail(runs.RunMetadata):
    rounds: int
    cost_usd: float


async def overview(ctx: Access) -> Overview:
    db, a = ctx.db, ctx.actor
    today = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    n, old = await runs.queue(db, a)
    return Overview(
        users=await accounts.counts(db, a),
        organizations=await orgs.count(db, a),
        projects=await projects.count(db, a),
        runs_today=await runs.counts(db, a, since=today),
        runs_month=await runs.counts(db, a, since=today.replace(day=1)),
        queue_depth=n,
        oldest_queued_at=old,
        worker_available=bool(await ctx.kernel.redis.exists("health:runs:sweep")),
        sandbox_available=bool(await ctx.kernel.redis.exists("health:runs:reap")),
        budget=await usage.budget(db, a, ctx.kernel.settings.ai_global_monthly_budget_usd),
        runs_paused=await runs.paused(db, a),
        deployments=await deployments.counts(db, a),
    )


async def user_detail(ctx: Access, uid: UUID) -> UserDetail:
    db, a = ctx.db, ctx.actor
    user = await accounts.profile(db, a, ctx.identity, uid)
    return UserDetail(
        **user.model_dump(),
        memberships=await orgs.memberships(db, a, user=uid),
        overrides=await usage.overrides(db, a, LimitScope.USER, uid),
        month_usd=await usage.total(db, a, user=uid),
        recent_audit=(await audit.search(db, a, 10, None, user_id=uid, embedded=True)).items,
    )


async def org_detail(ctx: Access, oid: UUID) -> OrgDetail:
    db, a = ctx.db, ctx.actor
    org = await orgs.get(db, a, oid, view=True)
    members = await orgs.memberships(db, a, org=oid)
    users = await users_by_ids(db, [m.user_id for m in members])
    return OrgDetail(
        **org.model_dump(),
        members=[Member(**m.model_dump(), email=users[m.user_id].email) for m in members],
        projects=await projects.count(db, a, oid),
        runs=await runs.counts(db, a, org=oid),
        deployments=await deployments.counts(db, a, oid),
        overrides=await usage.overrides(db, a, LimitScope.ORGANIZATION, oid),
        month_usd=await usage.total(db, a, org=oid),
    )


async def run_detail(ctx: Access, rid: UUID) -> RunDetail:
    db, a = ctx.db, ctx.actor
    info = await runs.detail(db, a, rid)
    return RunDetail(
        **info.model_dump(),
        rounds=await agent.rounds(db, a, rid),
        cost_usd=await usage.total(db, a, run=rid),
    )
