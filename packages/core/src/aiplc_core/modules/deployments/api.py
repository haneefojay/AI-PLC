"""``deploy.v1``: targets, deployments and their audit trail (docs/specs/deploy-protocol.md).

What belongs to another organisation answers 404. Registering a target and approving a deployment
work only at the rig (``403 off_site``). Stopping works from anywhere and asks for nothing.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Sequence
from datetime import timedelta
from enum import StrEnum
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ValidationFailedError
from aiplc_core.kernel.http.deps import DbDep, MetaDep, SettingsDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.pagination import DEFAULT_LIMIT, MAX_LIMIT
from aiplc_core.modules import audit
from aiplc_core.modules.deployments.access import (
    ApproverDep,
    DeploymentsDep,
    IsOnSiteDep,
    RequesterDep,
    SiteDep,
    StopperDep,
    TargetManagerDep,
)
from aiplc_core.modules.deployments.audit import DeploymentAudit, TargetAudit
from aiplc_core.modules.deployments.models import Deployment, DeploymentStatus
from aiplc_core.modules.deployments.schemas import (
    ApprovalReview,
    ApproveIn,
    AuditEntry,
    AuditPage,
    DeploymentCreate,
    DeploymentDetail,
    DeploymentOut,
    DeploymentPage,
    Person,
    SiteOut,
    TargetIn,
    TargetOut,
    TargetPage,
    TargetStatusOut,
)
from aiplc_core.modules.deployments.service import DeploymentService, TargetView, is_expired
from aiplc_core.modules.identity import users_by_ids
from aiplc_core.modules.organizations import CurrentOrgDep

STALE_AFTER = timedelta(seconds=20)
UNCONFIRMED_AFTER = timedelta(seconds=10)
#: A deployment has at most one event of each type.
MAX_HISTORY = 50

router = APIRouter(prefix="/v1", tags=["deployments"], responses=responses_for(401))

LimitQuery = Annotated[int, Query(ge=1, le=MAX_LIMIT)]
CursorQuery = Annotated[str | None, Query(max_length=64)]


class AuditedEntity(StrEnum):
    DEPLOYMENT = "deployment"
    TARGET = "target"


# --- presentation ---------------------------------------------------------------------------


async def _people(
    db: AsyncSession, ids: Iterable[uuid.UUID | None]
) -> dict[uuid.UUID | None, Person]:
    known = await users_by_ids(db, (one for one in ids if one is not None))
    people: dict[uuid.UUID | None, Person] = {
        key: Person(user_id=user.id, display_name=user.display_name) for key, user in known.items()
    }
    return people


NOBODY = Person(user_id=None, display_name=None)


async def _targets(db: AsyncSession, views: Sequence[TargetView]) -> list[TargetOut]:
    people = await _people(db, (view.version.created_by_user_id for view in views))
    return [
        TargetOut(
            id=view.target.id,
            site_id=view.target.site_id,
            version=view.version.version,
            profile=view.profile.document,
            profile_sha256=view.version.profile_sha256,
            blank_values=view.profile.blank_values(),
            created_at=view.version.created_at,
            changed_by=people.get(view.version.created_by_user_id, NOBODY),
        )
        for view in views
    ]


def _stop_state(row: Deployment) -> Literal["requested", "unconfirmed"] | None:
    waiting = row.status in (DeploymentStatus.DEPLOYING, DeploymentStatus.RUNNING)
    if row.stop_requested_at is None or not waiting:
        return None
    late = utcnow() - row.stop_requested_at > UNCONFIRMED_AFTER
    return "unconfirmed" if late else "requested"


async def _deployments(
    db: AsyncSession, service: DeploymentService, rows: Sequence[Deployment]
) -> list[DeploymentOut]:
    versions = await service.versions(db, (row.target_version_id for row in rows))
    people = await _people(
        db,
        (
            person
            for row in rows
            for person in (
                row.requested_by_user_id,
                row.approved_by_user_id,
                row.stopped_by_user_id,
            )
        ),
    )
    found: list[DeploymentOut] = []
    for row in rows:
        version = versions[row.target_version_id]
        stopped = row.stop_requested_at is not None
        found.append(
            DeploymentOut(
                id=row.id,
                project_id=row.project_id,
                target_id=row.target_id,
                target_name=version.profile["name"],
                target_version=version.version,
                board_type=version.profile["board"]["type"],
                program_id=row.program_id,
                program_name=row.program_name,
                program_version=row.program_version,
                program_sha256=row.program_sha256,
                run_id=row.run_id,
                status=DeploymentStatus.EXPIRED if is_expired(row) else row.status,  # pyright: ignore[reportArgumentType]
                failure=row.failure,  # pyright: ignore[reportArgumentType]
                stop_reason=row.stop_reason,  # pyright: ignore[reportArgumentType]
                stop_state=_stop_state(row),
                cleared=not row.on_runtime,
                replaces=row.replaces_deployment_id,
                requested_by=people.get(row.requested_by_user_id, NOBODY),
                requested_at=row.requested_at,
                expires_at=row.expires_at,
                approved_by=people.get(row.approved_by_user_id, NOBODY)
                if row.approved_at
                else None,
                approved_at=row.approved_at,
                same_person=row.same_person,
                stopped_by=people.get(row.stopped_by_user_id, NOBODY) if stopped else None,
                stop_requested_at=row.stop_requested_at,
                started_at=row.started_at,
                ended_at=row.ended_at,
            )
        )
    return found


async def _entries(db: AsyncSession, rows: Sequence[audit.AuditEvent]) -> list[AuditEntry]:
    people = await _people(db, (row.actor_user_id for row in rows))
    return [
        AuditEntry(
            id=row.id,
            occurred_at=row.occurred_at,
            type=row.event_type,
            actor=people.get(row.actor_user_id, NOBODY) if row.actor_user_id else None,
            details=row.details,
        )
        for row in rows
    ]


# --- site and targets -----------------------------------------------------------------------


@router.get("/site")
async def get_site(
    org: CurrentOrgDep,
    module: DeploymentsDep,
    settings: SettingsDep,
    on_site: IsOnSiteDep,
    db: DbDep,
) -> SiteOut:
    """Whether this instance stands at a rig, and whether you are at its computer."""
    target = None
    if settings.site_id is not None:
        target = await module.deployments.site_target(db, settings.site_id)
    mine = target is not None and target.organization_id == org.organization.id
    return SiteOut(
        site_id=settings.site_id, on_site=on_site, target_id=target.id if target and mine else None
    )


@router.get("/targets", responses=responses_for(422))
async def list_targets(
    org: CurrentOrgDep,
    module: DeploymentsDep,
    db: DbDep,
    limit: LimitQuery = DEFAULT_LIMIT,
    cursor: CursorQuery = None,
) -> TargetPage:
    page = await module.deployments.targets(db, org.organization.id, limit=limit, cursor=cursor)
    return TargetPage(items=await _targets(db, page.items), next_cursor=page.next_cursor)


@router.post(
    "/targets", status_code=status.HTTP_201_CREATED, responses=responses_for(403, 409, 422)
)
async def register_target(
    body: TargetIn,
    site_id: SiteDep,
    org: TargetManagerDep,
    module: DeploymentsDep,
    db: DbDep,
    meta: MetaDep,
) -> TargetOut:
    """Register the controller of this site. A site has one target."""
    view = await module.deployments.register(
        db,
        meta,
        organization_id=org.organization.id,
        user_id=org.user.id,
        site_id=site_id,
        document=body.profile,
    )
    return (await _targets(db, [view]))[0]


@router.get("/targets/{target_id}", responses=responses_for(404))
async def get_target(
    target_id: uuid.UUID, org: CurrentOrgDep, module: DeploymentsDep, db: DbDep
) -> TargetOut:
    view = await module.deployments.target(db, org.organization.id, target_id)
    return (await _targets(db, [view]))[0]


@router.post(
    "/targets/{target_id}/versions",
    status_code=status.HTTP_201_CREATED,
    responses={200: {"model": TargetOut, "description": "Nothing changed."}}
    | responses_for(403, 404, 409, 422),
)
async def change_target(
    target_id: uuid.UUID,
    body: TargetIn,
    site_id: SiteDep,
    org: TargetManagerDep,
    module: DeploymentsDep,
    db: DbDep,
    meta: MetaDep,
    response: Response,
) -> TargetOut:
    """Save a new version of the profile. Requests for the old version can no longer be approved."""
    view, changed = await module.deployments.change(
        db,
        meta,
        organization_id=org.organization.id,
        user_id=org.user.id,
        site_id=site_id,
        target_id=target_id,
        document=body.profile,
    )
    if not changed:
        response.status_code = status.HTTP_200_OK
    return (await _targets(db, [view]))[0]


@router.get("/targets/{target_id}/status", responses=responses_for(404))
async def get_target_status(
    target_id: uuid.UUID, org: CurrentOrgDep, module: DeploymentsDep, db: DbDep
) -> TargetStatusOut:
    """What the site worker last read from the runtime."""
    view = await module.deployments.target(db, org.organization.id, target_id)
    state = await module.deployments.state(db, target_id)
    board_type = view.profile.board.type
    if state is None:
        return TargetStatusOut(
            checked_at=None,
            stale=True,
            runtime=None,
            program="unknown",
            board="unknown",
            runtime_version=None,
            board_type=board_type,
        )
    return TargetStatusOut(
        checked_at=state.checked_at,
        stale=utcnow() - state.checked_at > STALE_AFTER,
        runtime=state.runtime,  # pyright: ignore[reportArgumentType]
        program=state.program,  # pyright: ignore[reportArgumentType]
        board=state.board,  # pyright: ignore[reportArgumentType]
        runtime_version=state.runtime_version,
        board_type=board_type,
    )


# --- deployments ----------------------------------------------------------------------------


@router.post(
    "/deployments", status_code=status.HTTP_201_CREATED, responses=responses_for(403, 404, 409, 422)
)
async def request_deployment(
    body: DeploymentCreate, org: RequesterDep, module: DeploymentsDep, db: DbDep, meta: MetaDep
) -> DeploymentOut:
    """Ask for a passed run's program to be deployed. An owner or administrator approves it at the
    rig within 24 hours. `422 not_deployable` has a `reason` for each problem."""
    row = await module.deployments.request(
        db,
        meta,
        organization_id=org.organization.id,
        user_id=org.user.id,
        run_id=body.run_id,
        target_id=body.target_id,
    )
    return (await _deployments(db, module.deployments, [row]))[0]


@router.get("/deployments", responses=responses_for(422))
async def list_deployments(
    org: CurrentOrgDep,
    module: DeploymentsDep,
    db: DbDep,
    project_id: uuid.UUID | None = None,
    target_id: uuid.UUID | None = None,
    limit: LimitQuery = DEFAULT_LIMIT,
    cursor: CursorQuery = None,
) -> DeploymentPage:
    page = await module.deployments.list(
        db,
        org.organization.id,
        project_id=project_id,
        target_id=target_id,
        limit=limit,
        cursor=cursor,
    )
    items = await _deployments(db, module.deployments, page.items)
    return DeploymentPage(items=items, next_cursor=page.next_cursor)


@router.get("/deployments/{deployment_id}", responses=responses_for(404))
async def get_deployment(
    deployment_id: uuid.UUID, org: CurrentOrgDep, module: DeploymentsDep, db: DbDep
) -> DeploymentDetail:
    row = await module.deployments.get(db, org.organization.id, deployment_id)
    history = await audit.organization_events(
        db,
        org.organization.id,
        DeploymentAudit,
        where={"deployment_id": str(row.id)},
        limit=MAX_HISTORY,
    )
    out = (await _deployments(db, module.deployments, [row]))[0]
    entries = await _entries(db, history.items[::-1])
    return DeploymentDetail(**out.model_dump(), history=entries)


@router.post(
    "/deployments/{deployment_id}/approval-token",
    status_code=status.HTTP_201_CREATED,
    responses=responses_for(403, 404, 409),
)
async def review_deployment(
    deployment_id: uuid.UUID,
    site_id: SiteDep,
    auth: ApproverDep,
    org: CurrentOrgDep,
    module: DeploymentsDep,
    db: DbDep,
) -> ApprovalReview:
    """Everything the approval covers, with a token that approves exactly that for 5 minutes."""
    review = await module.deployments.review(
        db,
        organization_id=org.organization.id,
        user_id=auth.user.id,
        session_id=auth.session.id,
        deployment_id=deployment_id,
        site_id=site_id,
    )
    rows = [review.deployment, *([review.replaces] if review.replaces else [])]
    shown = await _deployments(db, module.deployments, rows)
    return ApprovalReview(
        deployment=shown[0],
        profile=review.target.profile.document,
        replaces=shown[1] if review.replaces else None,
        same_person=review.deployment.requested_by_user_id == auth.user.id,
        token=review.token,
        expires_at=review.expires_at,
    )


@router.post(
    "/deployments/{deployment_id}/approve",
    status_code=status.HTTP_202_ACCEPTED,
    responses=responses_for(403, 404, 409, 422),
)
async def approve_deployment(
    deployment_id: uuid.UUID,
    body: ApproveIn,
    site_id: SiteDep,
    auth: ApproverDep,
    org: CurrentOrgDep,
    module: DeploymentsDep,
    db: DbDep,
    meta: MetaDep,
) -> DeploymentOut:
    """Approve what the token covers. The site worker then replaces the program on the rig."""
    row = await module.deployments.approve(
        db,
        meta,
        organization_id=org.organization.id,
        user_id=auth.user.id,
        session_id=auth.session.id,
        mfa_method=auth.session.mfa_method,
        deployment_id=deployment_id,
        site_id=site_id,
        token=body.token,
        program_name=body.program_name,
        program_version=body.program_version,
    )
    return (await _deployments(db, module.deployments, [row]))[0]


@router.post(
    "/deployments/{deployment_id}/stop",
    status_code=status.HTTP_202_ACCEPTED,
    responses=responses_for(403, 404, 409),
)
async def stop_deployment(
    deployment_id: uuid.UUID, org: StopperDep, module: DeploymentsDep, db: DbDep, meta: MetaDep
) -> DeploymentOut:
    """Withdraw a request, or stop the program on the rig. Works from anywhere, asks for nothing."""
    row = await module.deployments.stop(
        db,
        meta,
        organization_id=org.organization.id,
        user_id=org.user.id,
        deployment_id=deployment_id,
    )
    return (await _deployments(db, module.deployments, [row]))[0]


# --- audit ----------------------------------------------------------------------------------


@router.get("/audit", tags=["audit"], responses=responses_for(422))
async def list_audit_events(
    org: CurrentOrgDep,
    db: DbDep,
    entity: AuditedEntity,
    deployment_id: uuid.UUID | None = None,
    limit: LimitQuery = DEFAULT_LIMIT,
    cursor: CursorQuery = None,
) -> AuditPage:
    """Who did what to this organisation's deployments or targets, newest first."""
    if entity is AuditedEntity.TARGET and deployment_id is not None:
        raise ValidationFailedError("`deployment_id` goes with `entity=deployment`.")
    page = await audit.organization_events(
        db,
        org.organization.id,
        DeploymentAudit if entity is AuditedEntity.DEPLOYMENT else TargetAudit,
        where={"deployment_id": str(deployment_id)} if deployment_id else None,
        limit=limit,
        cursor=cursor,
    )
    return AuditPage(items=await _entries(db, page.items), next_cursor=page.next_cursor)
