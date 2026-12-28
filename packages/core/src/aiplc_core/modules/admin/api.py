"""Platform operations. Every route shares the same session and staff gate."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field

from aiplc_core.kernel.errors import ValidationFailedError
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.pagination import Page
from aiplc_core.modules.audit import StaffEvent
from aiplc_core.modules.audit import platform as audit
from aiplc_core.modules.deployments import platform as deployments
from aiplc_core.modules.identity import platform as accounts
from aiplc_core.modules.organizations import platform as orgs
from aiplc_core.modules.runs import Outbox, RunMode, RunsModule, RunStatus
from aiplc_core.modules.runs import platform as runs
from aiplc_core.modules.usage import LimitScope, UsageKey, UsageModule
from aiplc_core.modules.usage import platform as usage

from . import views
from .staff import Access, AdminAccessDep, StaffInfo, access, list_staff

router = APIRouter(
    prefix="/v1/admin",
    tags=["admin"],
    dependencies=[Depends(access)],
    responses=responses_for(401, 403, 404, 409, 422, 429),
)
Limit = Annotated[int, Query(ge=1, le=100)]
Cursor = Annotated[str | None, Query(max_length=64)]
Search = Annotated[str | None, Query(min_length=1, max_length=320)]
Mode = Literal["open", "invitation", "closed"]


class Reason(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=200)


class Confirm(Reason):
    confirmation: str

    def verify(self, expected: str) -> None:
        if self.confirmation != expected:
            raise ValidationFailedError(f"Type {expected} to confirm.")


class Switch(Confirm):
    paused: bool = Field(strict=True)


class BudgetChange(Reason):
    monthly_usd: float = Field(ge=0, le=1e9, allow_inf_nan=False)


class LimitChange(Reason):
    key: UsageKey
    value: Annotated[int, Field(strict=True, ge=0, le=2147483647)] | None


class ModeChange(Reason):
    mode: Mode


class Registration(BaseModel):
    mode: str


class Invite(Reason):
    email: EmailStr


class UsageReport(BaseModel):
    budget: usage.BudgetInfo
    items: list[usage.Spending]


@router.get("/overview")
async def overview(ctx: AdminAccessDep) -> views.Overview:
    return await views.overview(ctx)


@router.get("/staff")
async def staff(ctx: AdminAccessDep) -> list[StaffInfo]:
    return await list_staff(ctx)


@router.get("/users")
async def users(
    ctx: AdminAccessDep,
    q: Search = None,
    status: Literal["active", "suspended", "unverified"] | None = None,
    limit: Limit = 20,
    cursor: Cursor = None,
) -> Page[accounts.Customer]:
    result = await accounts.listing(ctx.db, ctx.actor, q, status, limit, cursor)
    await ctx.uow.commit()
    return result


@router.get("/users/{user_id}")
async def user(ctx: AdminAccessDep, user_id: UUID) -> views.UserDetail:
    result = await views.user_detail(ctx, user_id)
    await ctx.uow.commit()
    return result


async def account_action(ctx: Access, uid: UUID, body: Reason, event: StaffEvent) -> None:
    await accounts.act(ctx.uow, ctx.kernel, ctx.write(body.reason), ctx.identity, uid, event)
    await ctx.uow.commit()


@router.post("/users/{user_id}/suspend", status_code=204)
async def user_suspend(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.SUSPEND)


@router.post("/users/{user_id}/reactivate", status_code=204)
async def user_restore(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.RESTORE)


@router.post("/users/{user_id}/sessions/revoke", status_code=204)
async def user_logout(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.LOGOUT)


@router.post("/users/{user_id}/verification-email", status_code=204)
async def user_verify(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.VERIFY)


@router.post("/users/{user_id}/password-reset-email", status_code=204)
async def user_password(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.PASSWORD)


@router.post("/users/{user_id}/mfa-reset", status_code=204)
async def user_start(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.START)


@router.delete("/users/{user_id}/mfa-reset", status_code=204)
async def user_cancel(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.CANCEL)


@router.put("/users/{user_id}/limits", status_code=204)
async def user_limit(
    ctx: AdminAccessDep, user_id: UUID, body: LimitChange, request: Request
) -> None:
    actor = ctx.write(body.reason)
    actor.check(StaffEvent.USER_LIMIT)
    await accounts.target(ctx.db, actor, ctx.identity, user_id)
    module: UsageModule = request.app.state.modules.usage
    await usage.set_limit(
        ctx.db, actor, module.usage, LimitScope.USER, user_id, body.key, body.value
    )
    await ctx.uow.commit()


@router.get("/organizations")
async def organizations(
    ctx: AdminAccessDep, q: Search = None, limit: Limit = 20, cursor: Cursor = None
) -> Page[orgs.OrgItem]:
    result = await orgs.listing(ctx.db, ctx.actor, q, limit, cursor)
    await ctx.uow.commit()
    return result


@router.get("/organizations/{organization_id}")
async def organization(ctx: AdminAccessDep, organization_id: UUID) -> views.OrgDetail:
    result = await views.org_detail(ctx, organization_id)
    await ctx.uow.commit()
    return result


@router.post("/organizations/{organization_id}/suspend", status_code=204)
async def suspend_organization(
    ctx: AdminAccessDep, organization_id: UUID, body: Reason, request: Request
) -> None:
    actor = ctx.write(body.reason)
    await orgs.suspend(ctx.db, actor, organization_id, True)
    outbox = Outbox()
    module: RunsModule = request.app.state.modules.runs
    await runs.cancel_queued(ctx.db, actor, organization_id, module.runs, outbox)
    await ctx.uow.commit()
    await outbox.publish(ctx.kernel.redis)


@router.post("/organizations/{organization_id}/reactivate", status_code=204)
async def restore_organization(ctx: AdminAccessDep, organization_id: UUID, body: Reason) -> None:
    await orgs.suspend(ctx.db, ctx.write(body.reason), organization_id, False)
    await ctx.uow.commit()


@router.put("/organizations/{organization_id}/limits", status_code=204)
async def organization_limit(
    ctx: AdminAccessDep, organization_id: UUID, body: LimitChange, request: Request
) -> None:
    actor = ctx.write(body.reason)
    actor.check(StaffEvent.ORG_LIMIT)
    await orgs.get(ctx.db, actor, organization_id)
    module: UsageModule = request.app.state.modules.usage
    await usage.set_limit(
        ctx.db, actor, module.usage, LimitScope.ORGANIZATION, organization_id, body.key, body.value
    )
    await ctx.uow.commit()


@router.get("/runs")
async def list_runs(
    ctx: AdminAccessDep,
    limit: Limit = 20,
    cursor: Cursor = None,
    status: RunStatus | None = None,
    organization_id: UUID | None = None,
    mode: RunMode | None = None,
    since: AwareDatetime | None = None,
    until: AwareDatetime | None = None,
) -> Page[runs.RunInfo]:
    result = await runs.listing(
        ctx.db, ctx.actor, limit, cursor, status, organization_id, mode, since, until
    )
    await ctx.uow.commit()
    return result


@router.get("/runs/{run_id}")
async def run(ctx: AdminAccessDep, run_id: UUID) -> views.RunDetail:
    return await views.run_detail(ctx, run_id)


@router.post("/runs/{run_id}/cancel", status_code=204)
async def cancel(ctx: AdminAccessDep, run_id: UUID, body: Reason, request: Request) -> None:
    outbox = Outbox()
    module: RunsModule = request.app.state.modules.runs
    await runs.cancel(ctx.db, ctx.write(body.reason), run_id, module.runs, outbox)
    await ctx.uow.commit()
    await outbox.publish(ctx.kernel.redis)


@router.get("/usage")
async def report(
    ctx: AdminAccessDep, month: date | None = None, organization_id: UUID | None = None
) -> UsageReport:
    result = UsageReport(
        budget=await usage.budget(
            ctx.db, ctx.actor, ctx.kernel.settings.ai_global_monthly_budget_usd
        ),
        items=await usage.report(ctx.db, ctx.actor, month, organization_id),
    )
    await ctx.uow.commit()
    return result


@router.put("/usage/budget", status_code=204)
async def budget(ctx: AdminAccessDep, body: BudgetChange) -> None:
    await usage.configure(ctx.db, ctx.write(body.reason), body.monthly_usd)
    await ctx.uow.commit()


@router.get("/switches")
async def switches(ctx: AdminAccessDep) -> views.Switches:
    budget = await usage.budget(ctx.db, ctx.actor, ctx.kernel.settings.ai_global_monthly_budget_usd)
    return views.Switches(ai_paused=budget.paused, runs_paused=await runs.paused(ctx.db, ctx.actor))


@router.put("/switches/{switch}", status_code=204)
async def change_switch(ctx: AdminAccessDep, switch: Literal["ai", "runs"], body: Switch) -> None:
    ctx.actor.check(admin=True)
    body.verify(("pause " if body.paused else "resume ") + switch)
    actor = ctx.write(body.reason)
    if switch == "ai":
        await usage.configure(
            ctx.db, actor, ctx.kernel.settings.ai_global_monthly_budget_usd, body.paused
        )
    else:
        await runs.set_paused(ctx.db, actor, body.paused)
    await ctx.uow.commit()


@router.post("/sessions/revoke-all", status_code=204)
async def revoke_all(ctx: AdminAccessDep, body: Confirm) -> None:
    ctx.actor.check(admin=True)
    body.verify("revoke all sessions")
    await accounts.revoke_everyone(ctx.uow, ctx.kernel, ctx.write(body.reason), ctx.session_id)
    await ctx.uow.commit()


@router.get("/registration")
async def registration(ctx: AdminAccessDep) -> Registration:
    return Registration(mode=await accounts.mode(ctx.db, ctx.actor))


@router.put("/registration", status_code=204)
async def update_registration(ctx: AdminAccessDep, body: ModeChange) -> None:
    await accounts.set_mode(ctx.db, ctx.write(body.reason), body.mode)
    await ctx.uow.commit()


@router.get("/beta-invitations")
async def invitations(
    ctx: AdminAccessDep, limit: Limit = 20, cursor: Cursor = None
) -> Page[accounts.BetaItem]:
    return await accounts.invitations(ctx.db, ctx.actor, limit, cursor)


@router.post("/beta-invitations", status_code=204)
async def invite(ctx: AdminAccessDep, body: Invite) -> None:
    await accounts.invite(ctx.uow, ctx.kernel, ctx.write(body.reason), body.email)
    await ctx.uow.commit()


@router.delete("/beta-invitations/{invitation_id}", status_code=204)
async def revoke_invite(ctx: AdminAccessDep, invitation_id: UUID, body: Reason) -> None:
    await accounts.withdraw(ctx.db, ctx.write(body.reason), invitation_id)
    await ctx.uow.commit()


@router.get("/deployments")
async def fleet(
    ctx: AdminAccessDep,
    limit: Limit = 20,
    cursor: Cursor = None,
    target_cursor: Cursor = None,
) -> deployments.Fleet:
    return await deployments.listing(ctx.db, ctx.actor, limit, cursor, target_cursor)


@router.get("/audit")
async def log(
    ctx: AdminAccessDep,
    limit: Limit = 20,
    cursor: Cursor = None,
    event_type: Search = None,
    user_id: UUID | None = None,
    organization_id: UUID | None = None,
) -> Page[audit.AuditItem]:
    result = await audit.search(
        ctx.db, ctx.actor, limit, cursor, event_type, user_id, organization_id
    )
    await ctx.uow.commit()
    return result


@router.post("/users/{user_id}/deletion", status_code=204)
async def user_delete(ctx: AdminAccessDep, user_id: UUID, body: Reason) -> None:
    await account_action(ctx, user_id, body, StaffEvent.DELETE_ACCOUNT)
