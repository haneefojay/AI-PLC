"""Projects' request dependencies: the module's services."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request

from aiplc_core.modules.projects.module import ProjectsModule


def get_projects(request: Request) -> ProjectsModule:
    projects: ProjectsModule = request.app.state.modules.projects
    return projects


ProjectsDep = Annotated[ProjectsModule, Depends(get_projects)]
