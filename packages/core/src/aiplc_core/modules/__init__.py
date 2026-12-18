"""Product modules (ADR-0017): each one a vertical slice behind its own public interface.

``build_modules(kernel)`` builds every module in dependency order and wires the hooks, so the API
and the worker are always assembled the same way.
"""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.modules import identity, organizations, plants, projects, toolchain


@dataclass(frozen=True)
class Modules:
    identity: identity.IdentityModule
    organizations: organizations.OrganizationsModule
    projects: projects.ProjectsModule
    toolchain: toolchain.ToolchainModule
    plants: plants.PlantsModule


def build_modules(kernel: Kernel) -> Modules:
    return Modules(
        identity=identity.build(
            kernel,
            on_registered=organizations.create_personal_organization,
            active_organization=organizations.default_organization_id,
        ),
        organizations=organizations.build(kernel),
        projects=projects.build(kernel),
        toolchain=toolchain.build(kernel),
        plants=plants.build(kernel),
    )
