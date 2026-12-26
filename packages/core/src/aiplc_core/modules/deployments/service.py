"""Targets, requests, approvals and stops (docs/specs/deploy-protocol.md sections 1 to 6).

Everything that changes a target's deployments first locks the target's row, so requests, approvals,
stops and the site worker follow each other. This service never talks to the runtime.
"""

from __future__ import annotations

import hmac
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import (
    ApprovalChangedError,
    ConflictError,
    NotDeployableError,
    NotFoundError,
    ValidationFailedError,
)
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.pagination import Page, decode_cursor, encode_cursor
from aiplc_core.modules import audit
from aiplc_core.modules.deployments.audit import DeploymentAudit, TargetAudit
from aiplc_core.modules.deployments.compatibility import hardware_plant, problems
from aiplc_core.modules.deployments.models import (
    Deployment,
    DeploymentApproval,
    DeploymentStatus,
    StopReason,
    Target,
    TargetState,
    TargetVersion,
)
from aiplc_core.modules.deployments.roles import require_role
from aiplc_core.modules.identity import PlatformRoleResolver
from aiplc_core.modules.organizations import Action, membership_for
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs import ProgramVersion, RunsModule
from aiplc_ladder import outline
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.target import (
    TargetProfile,
    TargetProfileError,
    io_problems,
    load_target_profile,
)

REQUEST_LIFETIME = timedelta(hours=24)
TOKEN_LIFETIME = timedelta(minutes=5)

NO_TARGET = "Target not found."
NO_DEPLOYMENT = "Deployment not found."
ON_ITS_WAY = (DeploymentStatus.APPROVED.value, DeploymentStatus.DEPLOYING.value)
ON_THE_RIG = (DeploymentStatus.DEPLOYING.value, DeploymentStatus.RUNNING.value)


@dataclass(frozen=True)
class TargetView:
    target: Target
    version: TargetVersion
    profile: TargetProfile


@dataclass(frozen=True)
class Review:
    deployment: Deployment
    target: TargetView
    replaces: Deployment | None
    token: str
    expires_at: Any


def facts(deployment: Deployment, target_version: int) -> dict[str, Any]:
    """What every audit event of a deployment says."""
    return {
        "deployment_id": str(deployment.id),
        "program_id": str(deployment.program_id),
        "program_name": deployment.program_name,
        "program_version": deployment.program_version,
        "program_sha256": deployment.program_sha256,
        "run_id": str(deployment.run_id),
        "target_id": str(deployment.target_id),
        "target_version": target_version,
    }


def is_expired(deployment: Deployment) -> bool:
    return deployment.status == DeploymentStatus.REQUESTED and deployment.expires_at <= utcnow()


class DeploymentService:
    def __init__(
        self,
        runs: RunsModule,
        projects: ProjectService,
        plants: PlantRegistry,
        role_for: PlatformRoleResolver,
    ) -> None:
        self.role_for = role_for
        self._runs = runs
        self._projects = projects
        self._plants = plants

    # --- targets --------------------------------------------------------------------------

    async def site_target(self, db: AsyncSession, site_id: str) -> Target | None:
        return await db.scalar(select(Target).where(Target.site_id == site_id))

    async def _view(self, db: AsyncSession, target: Target) -> TargetView:
        version = await db.scalar(
            select(TargetVersion)
            .where(TargetVersion.target_id == target.id)
            .where(TargetVersion.version == target.current_version)
        )
        assert version is not None  # noqa: S101 - written with the target
        return TargetView(target, version, load_target_profile(version.profile))

    async def target(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        target_id: uuid.UUID,
        *,
        lock: bool = False,
    ) -> TargetView:
        query = (
            select(Target)
            .where(Target.id == target_id)
            .where(Target.organization_id == organization_id)
        )
        if lock:
            query = query.with_for_update().execution_options(populate_existing=True)
        found = await db.scalar(query)
        if found is None:
            raise NotFoundError(NO_TARGET)
        return await self._view(db, found)

    async def targets(
        self, db: AsyncSession, organization_id: uuid.UUID, *, limit: int, cursor: str | None
    ) -> Page[TargetView]:
        query = select(Target).where(Target.organization_id == organization_id)
        after = decode_cursor(cursor)
        if after is not None:
            query = query.where(Target.id < after)
        rows = list(await db.scalars(query.order_by(Target.id.desc()).limit(limit + 1)))
        items = [await self._view(db, target) for target in rows[:limit]]
        more = len(rows) > limit
        return Page(items, encode_cursor(items[-1].target.id) if more else None)

    async def state(self, db: AsyncSession, target_id: uuid.UUID) -> TargetState | None:
        return await db.get(TargetState, target_id)

    def _checked(self, document: dict[str, Any]) -> TargetProfile:
        """The profile, if it fits a repository plant that stands for hardware (section 1)."""
        try:
            profile = load_target_profile(document)
        except TargetProfileError as error:
            found = error.problems
        else:
            plant = hardware_plant(self._plants, profile.plant)
            if plant is not None:
                found = io_problems(profile, plant)
            else:
                found = [f"plant: {profile.plant!r} does not stand for real hardware."]
            if not found:
                return profile
        raise ValidationFailedError(
            "The target profile cannot be used.",
            details=[
                {"location": ["body", "profile"], "message": text, "type": "target_profile"}
                for text in found
            ],
        )

    async def register(
        self,
        db: AsyncSession,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        site_id: str,
        document: dict[str, Any],
    ) -> TargetView:
        profile = self._checked(document)
        taken = ConflictError("This site already has a target. Change it instead.")
        if await self.site_target(db, site_id) is not None:
            raise taken
        target = Target(organization_id=organization_id, site_id=site_id, current_version=1)
        db.add(target)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise taken from None
        version = self._add_version(db, target, profile, user_id)
        await db.flush()
        self._record_target(db, TargetAudit.REGISTERED, meta, target, version, user_id)
        await db.commit()
        return TargetView(target, version, profile)

    async def change(
        self,
        db: AsyncSession,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        site_id: str,
        target_id: uuid.UUID,
        document: dict[str, Any],
    ) -> tuple[TargetView, bool]:
        """A new version of the profile; False when nothing changed."""
        view = await self.target(db, organization_id, target_id, lock=True)
        if view.target.site_id != site_id:
            raise NotFoundError(NO_TARGET)  # another site's target is changed at that site
        profile = self._checked(document)
        if profile.sha256 == view.version.profile_sha256:
            return view, False
        if await self._one(db, target_id, ON_ITS_WAY) is not None:
            raise ConflictError("A deployment is on its way to this target. Wait, or stop it.")
        view.target.current_version += 1
        version = self._add_version(db, view.target, profile, user_id)
        await db.flush()
        self._record_target(db, TargetAudit.CHANGED, meta, view.target, version, user_id)
        await db.commit()
        return TargetView(view.target, version, profile), True

    @staticmethod
    def _add_version(
        db: AsyncSession, target: Target, profile: TargetProfile, user_id: uuid.UUID
    ) -> TargetVersion:
        version = TargetVersion(
            target_id=target.id,
            version=target.current_version,
            profile=profile.document,
            profile_sha256=profile.sha256,
            created_by_user_id=user_id,
        )
        db.add(version)
        return version

    @staticmethod
    def _record_target(
        db: AsyncSession,
        event: TargetAudit,
        meta: RequestMeta,
        target: Target,
        version: TargetVersion,
        user_id: uuid.UUID,
    ) -> None:
        audit.record(
            db,
            event,
            meta,
            actor_user_id=user_id,
            organization_id=target.organization_id,
            details={
                "target_id": str(target.id),
                "target_version": version.version,
                "profile_sha256": version.profile_sha256,
            },
        )

    # --- reading deployments --------------------------------------------------------------

    async def get(
        self, db: AsyncSession, organization_id: uuid.UUID, deployment_id: uuid.UUID
    ) -> Deployment:
        found = await db.scalar(
            select(Deployment)
            .where(Deployment.id == deployment_id)
            .where(Deployment.organization_id == organization_id)
            .execution_options(populate_existing=True)
        )
        if found is None:
            raise NotFoundError(NO_DEPLOYMENT)
        return found

    async def list(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        *,
        project_id: uuid.UUID | None,
        target_id: uuid.UUID | None,
        limit: int,
        cursor: str | None,
    ) -> Page[Deployment]:
        query = select(Deployment).where(Deployment.organization_id == organization_id)
        if project_id is not None:
            query = query.where(Deployment.project_id == project_id)
        if target_id is not None:
            query = query.where(Deployment.target_id == target_id)
        after = decode_cursor(cursor)
        if after is not None:
            query = query.where(Deployment.id < after)
        rows = list(await db.scalars(query.order_by(Deployment.id.desc()).limit(limit + 1)))
        items = rows[:limit]
        return Page(items, encode_cursor(items[-1].id) if len(rows) > limit else None)

    async def versions(
        self, db: AsyncSession, ids: Iterable[uuid.UUID]
    ) -> dict[uuid.UUID, TargetVersion]:
        rows = await db.scalars(select(TargetVersion).where(TargetVersion.id.in_(set(ids))))
        return {row.id: row for row in rows}

    async def _one(
        self, db: AsyncSession, target_id: uuid.UUID, statuses: tuple[str, ...]
    ) -> Deployment | None:
        return await db.scalar(
            select(Deployment)
            .where(Deployment.target_id == target_id)
            .where(Deployment.status.in_(statuses))
            .execution_options(populate_existing=True)
        )

    # --- request --------------------------------------------------------------------------

    async def request(
        self,
        db: AsyncSession,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        run_id: uuid.UUID,
        target_id: uuid.UUID,
    ) -> Deployment:
        run = await self._runs.runs.get(db, organization_id, run_id)
        view = await self.target(db, organization_id, target_id, lock=True)
        if run.program_id is None:
            raise NotDeployableError(
                details=[{"reason": "run_not_passed", "message": "The run has no program."}]
            )
        program = await self._runs.programs.get(db, organization_id, run.program_id)
        found = problems(run, program, view.profile, self._plants)
        if found:
            raise NotDeployableError(details=[problem.detail() for problem in found])
        project = await self._projects.get(db, organization_id, program.project_id)
        if project.archived_at is not None:
            raise ConflictError("This project is archived. Restore it to deploy from it.")
        name = outline(program.source)
        assert name is not None  # noqa: S101 - ``problems`` read it
        now = utcnow()
        deployment = Deployment(
            organization_id=organization_id,
            project_id=program.project_id,
            target_id=target_id,
            target_version_id=view.version.id,
            program_id=program.id,
            program_name=name.name[:128],
            program_version=program.version,
            program_sha256=program.sha256,
            run_id=run.id,
            status=DeploymentStatus.REQUESTED.value,
            on_runtime=False,
            requested_by_user_id=user_id,
            requested_at=now,
            expires_at=now + REQUEST_LIFETIME,
        )
        db.add(deployment)
        await db.flush()
        self._record(db, DeploymentAudit.REQUESTED, meta, deployment, view.version.version, user_id)
        await db.commit()
        return deployment

    # --- approval -------------------------------------------------------------------------

    async def _awaiting(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        deployment_id: uuid.UUID,
        site_id: str,
    ) -> tuple[Deployment, TargetView, Deployment | None]:
        """A request that can be approved here and now, its target (locked), and the running one."""
        deployment = await self.get(db, organization_id, deployment_id)
        view = await self.target(db, organization_id, deployment.target_id, lock=True)
        deployment = await self.get(db, organization_id, deployment_id)
        if view.target.site_id != site_id:
            raise ConflictError("This deployment is for another site.")
        if is_expired(deployment):
            await self.expire(db, deployment, view.version.version)
            await db.commit()
        if deployment.status != DeploymentStatus.REQUESTED:
            raise ConflictError(f"The deployment is {deployment.status}, so it cannot be approved.")
        if deployment.target_version_id != view.version.id:
            raise ConflictError("The target changed since the request. Request a new deployment.")
        run = await self._runs.runs.get(db, organization_id, deployment.run_id)
        program = await self._runs.programs.get(db, organization_id, deployment.program_id)
        found = problems(run, program, view.profile, self._plants)
        if found:
            raise ConflictError(
                "This run no longer qualifies for the target. Request a new deployment.",
                details=[problem.detail() for problem in found],
            )
        if await self._one(db, view.target.id, ON_ITS_WAY) is not None:
            raise ConflictError("Another deployment is on its way to this target.")
        running = await self._one(db, view.target.id, (DeploymentStatus.RUNNING.value,))
        return deployment, view, running

    async def review(
        self,
        db: AsyncSession,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        session_id: uuid.UUID,
        deployment_id: uuid.UUID,
        site_id: str,
    ) -> Review:
        """What an approval would cover now, with the token that approves exactly that."""
        deployment, view, running = await self._awaiting(
            db, organization_id, deployment_id, site_id
        )
        token = new_token()
        values = {
            "token_sha256": hash_token(token),
            "user_id": user_id,
            "session_id": session_id,
            "replaces_deployment_id": running.id if running else None,
            "expires_at": utcnow() + TOKEN_LIFETIME,
        }
        statement = insert(DeploymentApproval).values(deployment_id=deployment.id, **values)
        await db.execute(
            statement.on_conflict_do_update(
                index_elements=[DeploymentApproval.deployment_id], set_=values
            )
        )
        await db.commit()
        return Review(deployment, view, running, token, values["expires_at"])

    async def approve(
        self,
        db: AsyncSession,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        session_id: uuid.UUID,
        mfa_method: str | None,
        deployment_id: uuid.UUID,
        site_id: str,
        token: str,
        program_name: str,
        program_version: int,
    ) -> Deployment:
        deployment, view, running = await self._awaiting(
            db, organization_id, deployment_id, site_id
        )
        # The role as it is now, and it stays so until this approval is saved.
        _, membership = await membership_for(db, user_id, organization_id, hold=True)
        await require_role(db, self.role_for, membership, Action.APPROVE_DEPLOYMENTS)
        approval = await db.get(DeploymentApproval, deployment.id, populate_existing=True)
        valid = (
            approval is not None
            and hmac.compare_digest(approval.token_sha256, hash_token(token))
            and approval.user_id == user_id
            and approval.session_id == session_id
            and approval.expires_at > utcnow()
            and approval.replaces_deployment_id == (running.id if running else None)
        )
        if not valid:
            raise ApprovalChangedError()
        typed = {
            "program_name": program_name == deployment.program_name,
            "program_version": program_version == deployment.program_version,
        }
        if not all(typed.values()):
            raise ValidationFailedError(
                "This is not the program you are approving.",
                details=[
                    {"location": ["body", field], "message": "It differs.", "type": "mismatch"}
                    for field, right in typed.items()
                    if not right
                ],
            )
        same_person = deployment.requested_by_user_id == user_id
        deployment.status = DeploymentStatus.APPROVED.value
        deployment.approved_by_user_id = user_id
        deployment.approved_at = utcnow()
        deployment.same_person = same_person
        deployment.replaces_deployment_id = running.id if running else None
        await db.execute(
            delete(DeploymentApproval).where(DeploymentApproval.deployment_id == deployment.id)
        )
        self._record(
            db,
            DeploymentAudit.APPROVED,
            meta,
            deployment,
            view.version.version,
            user_id,
            requested_by=str(deployment.requested_by_user_id)
            if deployment.requested_by_user_id
            else None,
            same_person=same_person,
            mfa_method=mfa_method,
            replaces=str(running.id) if running else None,
        )
        await db.commit()
        return deployment

    async def expire(self, db: AsyncSession, deployment: Deployment, target_version: int) -> None:
        deployment.status = DeploymentStatus.EXPIRED.value
        deployment.ended_at = utcnow()
        self._record(db, DeploymentAudit.EXPIRED, RequestMeta(), deployment, target_version, None)
        await db.flush()

    # --- stop -----------------------------------------------------------------------------

    async def stop(
        self,
        db: AsyncSession,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID,
        user_id: uuid.UUID,
        deployment_id: uuid.UUID,
    ) -> Deployment:
        """Withdraw a request, or ask the site worker to stop the rig (section 6)."""
        deployment = await self.get(db, organization_id, deployment_id)
        # Lock without reading the profile: nothing about it may ever stand in a stop's way.
        await db.execute(
            select(Target.id).where(Target.id == deployment.target_id).with_for_update()
        )
        deployment = await self.get(db, organization_id, deployment_id)
        if deployment.status == DeploymentStatus.STOPPED:
            return deployment
        if deployment.status in (DeploymentStatus.FAILED, DeploymentStatus.EXPIRED):
            raise ConflictError(f"The deployment is {deployment.status}, so there is no stop.")
        affected = [deployment]
        if deployment.status in ON_THE_RIG:
            affected = list(
                await db.scalars(
                    select(Deployment)
                    .where(Deployment.target_id == deployment.target_id)
                    .where(Deployment.status.in_((*ON_ITS_WAY, DeploymentStatus.RUNNING.value)))
                    .execution_options(populate_existing=True)
                )
            )
        versions = await self.versions(db, (d.target_version_id for d in affected))
        now = utcnow()
        for one in affected:
            number = versions[one.target_version_id].version
            if one.status in ON_THE_RIG:
                if one.stop_requested_at is not None:
                    continue
                one.stop_requested_at = now
                one.stopped_by_user_id = user_id
                event = DeploymentAudit.STOP_REQUESTED
            else:
                one.status = DeploymentStatus.STOPPED.value
                one.stop_reason = StopReason.WITHDRAWN.value
                one.stopped_by_user_id = user_id
                one.stop_requested_at = one.ended_at = now
                event = DeploymentAudit.STOPPED
            self._record(db, event, meta, one, number, user_id)
        await db.commit()
        return deployment

    # --- shared ---------------------------------------------------------------------------

    def _record(
        self,
        db: AsyncSession,
        event: DeploymentAudit,
        meta: RequestMeta,
        deployment: Deployment,
        target_version: int,
        user_id: uuid.UUID | None,
        **details: Any,
    ) -> None:
        audit.record(
            db,
            event,
            meta,
            actor_user_id=user_id,
            organization_id=deployment.organization_id,
            details={**facts(deployment, target_version), **details},
        )

    async def program(self, db: AsyncSession, deployment: Deployment) -> ProgramVersion:
        return await self._runs.programs.get_any(db, deployment.program_id)
