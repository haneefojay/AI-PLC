"""Projects module: projects in an organisation (docs/specs/projects.md). This file is its
public interface (ADR-0017 rule 2).
"""

from aiplc_core.modules.projects import models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the table
from aiplc_core.modules.projects.api import router
from aiplc_core.modules.projects.deps import ProjectsDep
from aiplc_core.modules.projects.module import ProjectsModule, build
from aiplc_core.modules.projects.service import ProjectService, ProjectStatus

from . import account as account

__all__ = [
    "ProjectService",
    "ProjectStatus",
    "ProjectsDep",
    "ProjectsModule",
    "build",
    "router",
]
