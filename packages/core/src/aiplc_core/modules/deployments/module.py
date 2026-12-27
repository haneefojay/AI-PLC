"""Build the deployments module."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.modules.deployments.service import DeploymentService
from aiplc_core.modules.identity import PlatformRoleResolver
from aiplc_core.modules.plants import PlantsModule
from aiplc_core.modules.projects import ProjectsModule
from aiplc_core.modules.runs import RunsModule


@dataclass(frozen=True)
class DeploymentsModule:
    deployments: DeploymentService


def build(
    *,
    projects: ProjectsModule,
    plants: PlantsModule,
    runs: RunsModule,
    role_for: PlatformRoleResolver,
) -> DeploymentsModule:
    return DeploymentsModule(
        deployments=DeploymentService(runs, projects.projects, plants.registry, role_for)
    )
