"""Build the projects module."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.modules.projects.service import ProjectService


@dataclass(frozen=True)
class ProjectsModule:
    projects: ProjectService


def build(kernel: Kernel) -> ProjectsModule:
    return ProjectsModule(projects=ProjectService())
