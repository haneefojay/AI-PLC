"""``projects.v1``: projects in the session's active organisation.

Contract: docs/specs/projects.md. A project in another organisation answers 404.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, StringConstraints

from aiplc_api.deps import ServicesDep
from aiplc_core.db.models import Project
from aiplc_core.kernel.http.deps import DbDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.kernel.pagination import DEFAULT_LIMIT, MAX_LIMIT
from aiplc_core.modules.organizations import Action, CurrentOrgDep, require
from aiplc_core.projects import ProjectStatus

router = APIRouter(prefix="/v1/projects", tags=["projects"])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Description = Annotated[str, StringConstraints(max_length=2000)]


class ProjectOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    description: str | None
    created_by_user_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None


class ProjectPage(BaseModel):
    items: list[ProjectOut]
    next_cursor: str | None


class ProjectCreate(BaseModel):
    name: Name
    description: Description | None = None


class ProjectUpdate(BaseModel):
    name: Name | None = None
    description: Description | None = None


def _out(project: Project) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        organization_id=project.organization_id,
        name=project.name,
        description=project.description,
        created_by_user_id=project.created_by_user_id,
        created_at=project.created_at,
        updated_at=project.updated_at,
        archived_at=project.archived_at,
    )


@router.get("", responses=responses_for(401, 422))
async def list_projects(
    org: CurrentOrgDep,
    services: ServicesDep,
    db: DbDep,
    status: ProjectStatus = ProjectStatus.ACTIVE,
    q: Annotated[str | None, Query(min_length=1, max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
) -> ProjectPage:
    page = await services.projects.list(
        db, org.organization.id, status=status, query=q, limit=limit, cursor=cursor
    )
    return ProjectPage(items=[_out(p) for p in page.items], next_cursor=page.next_cursor)


@router.post("", status_code=status.HTTP_201_CREATED, responses=responses_for(401, 403, 422))
async def create_project(
    body: ProjectCreate, org: CurrentOrgDep, services: ServicesDep, db: DbDep
) -> ProjectOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    project = await services.projects.create(
        db,
        org.organization.id,
        name=body.name,
        description=body.description,
        created_by=org.user.id,
    )
    return _out(project)


@router.get("/{project_id}", responses=responses_for(401, 404))
async def get_project(
    project_id: uuid.UUID, org: CurrentOrgDep, services: ServicesDep, db: DbDep
) -> ProjectOut:
    return _out(await services.projects.get(db, org.organization.id, project_id))


@router.patch("/{project_id}", responses=responses_for(401, 403, 404, 409, 422))
async def update_project(
    project_id: uuid.UUID, body: ProjectUpdate, org: CurrentOrgDep, services: ServicesDep, db: DbDep
) -> ProjectOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    project = await services.projects.update(
        db,
        org.organization.id,
        project_id,
        name=body.name,
        description=body.description,
        description_set="description" in body.model_fields_set,
    )
    return _out(project)


@router.post("/{project_id}/archive", responses=responses_for(401, 403, 404))
async def archive_project(
    project_id: uuid.UUID, org: CurrentOrgDep, services: ServicesDep, db: DbDep
) -> ProjectOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    return _out(await services.projects.archive(db, org.organization.id, project_id))


@router.post("/{project_id}/restore", responses=responses_for(401, 403, 404))
async def restore_project(
    project_id: uuid.UUID, org: CurrentOrgDep, services: ServicesDep, db: DbDep
) -> ProjectOut:
    require(org.membership, Action.WORK_ON_PROJECTS)
    return _out(await services.projects.restore(db, org.organization.id, project_id))
