"""The benchmark's own user, organisation and project. Nobody can sign in as this user: it has no
password, and its address is in a domain that cannot receive mail (RFC 2606)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.identity import User, user_id_by_email
from aiplc_core.modules.organizations import create_personal_organization, default_organization_id
from aiplc_core.modules.projects import ProjectService, ProjectStatus

EMAIL = "benchmark@zoralogic.invalid"
NAME = "Benchmark"
META = RequestMeta(user_agent="aiplc-benchmark")


@dataclass(frozen=True)
class Workspace:
    user_id: uuid.UUID
    organization_id: uuid.UUID
    project_id: uuid.UUID


async def ensure(uow: UnitOfWork, projects: ProjectService) -> Workspace:
    """The workspace, made on first use. Only one benchmark process runs at a time."""
    db = uow.session
    user_id = await user_id_by_email(db, EMAIL)
    user = await db.get(User, user_id) if user_id else None
    if user is None:
        user = User(email=EMAIL, email_normalized=EMAIL, display_name=NAME)
        db.add(user)
        await db.flush()
        organization_id = await create_personal_organization(uow, user=user, meta=META)
    else:
        found = await default_organization_id(db, user)
        if found is None:
            raise RuntimeError("the benchmark user has no organisation")
        organization_id = found
    page = await projects.list(
        db, organization_id, status=ProjectStatus.ACTIVE, query=None, limit=1, cursor=None
    )
    if page.items:
        project = page.items[0]
    else:
        project = await projects.create(
            db, organization_id, name=NAME, description=None, created_by=user.id
        )
    return Workspace(user.id, organization_id, project.id)
