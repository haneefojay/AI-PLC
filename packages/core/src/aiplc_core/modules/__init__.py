"""Product modules (ADR-0017): each one a vertical slice behind its own public interface.

``build_modules(kernel)`` builds every module in dependency order and wires the hooks, so the API
and the worker are always assembled the same way. ``register_jobs(queue)`` registers every job:
the kernel's and each module's (the API registers them to enqueue, the worker to run them).
Importing this package imports every module, which registers their tables and email templates.
"""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel, register_kernel_jobs
from aiplc_core.kernel.jobs import TaskiqJobQueue
from aiplc_core.modules import audit, identity, organizations, plants, projects, toolchain

__all__ = [
    "Modules",
    "audit",
    "build_modules",
    "identity",
    "organizations",
    "plants",
    "projects",
    "register_jobs",
    "toolchain",
]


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


def register_jobs(queue: TaskiqJobQueue) -> None:
    """Every job the worker runs. No module has jobs of its own yet (B4 adds the first)."""
    register_kernel_jobs(queue)
