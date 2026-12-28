"""Product modules (ADR-0017): each one a vertical slice behind its own public interface.

``build_modules(kernel)`` builds every module in dependency order and wires the hooks, so the API
and the worker are always assembled the same way. ``register_jobs(queue, run_queue)`` registers
every job: the kernel's and each module's (the API registers them to enqueue, the workers to run
them).
Importing this package imports every module, which registers their tables and email templates.
"""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel, register_kernel_jobs
from aiplc_core.kernel.config import Settings, get_settings
from aiplc_core.kernel.jobs import TaskiqJobQueue
from aiplc_core.modules import (
    admin,
    agent,
    audit,
    deployments,
    evaluation,
    exports,
    identity,
    ladder,
    organizations,
    plants,
    projects,
    runs,
    toolchain,
    usage,
)

__all__ = [
    "Modules",
    "admin",
    "agent",
    "audit",
    "build_modules",
    "deployments",
    "evaluation",
    "exports",
    "identity",
    "ladder",
    "organizations",
    "plants",
    "projects",
    "register_jobs",
    "runs",
    "toolchain",
    "usage",
]


@dataclass(frozen=True)
class Modules:
    identity: identity.IdentityModule
    organizations: organizations.OrganizationsModule
    projects: projects.ProjectsModule
    toolchain: toolchain.ToolchainModule
    plants: plants.PlantsModule
    usage: usage.UsageModule
    runs: runs.RunsModule
    agent: agent.AgentService
    evaluation: evaluation.BenchmarkService
    exports: exports.ExportService
    deployments: deployments.DeploymentsModule


def build_modules(kernel: Kernel) -> Modules:
    projects_module = projects.build(kernel)
    plants_module = plants.build(kernel)
    usage_module = usage.build(kernel)
    run_module = runs.build(
        kernel, projects=projects_module, plants=plants_module, usage=usage_module
    )
    agent_module = agent.AgentService(
        kernel, projects_module.projects, plants_module.registry, run_module
    )
    run_module.runs.agent = agent_module
    return Modules(
        identity=identity.build(
            kernel,
            data=identity.AccountDataService(
                scope=organizations.account.scope,
                check_site=deployments.account.check,
                check_runs=runs.account.check,
                cleanup=organizations.account.cleanup,
                anonymize=usage.account.anonymize,
                projects=projects.account.export,
                runs=runs.account.export,
                agent=agent.account.export,
                plants=plants.account.export,
            ),
            role_for=admin.role_for,
            on_registered=organizations.create_personal_organization,
            active_organization=organizations.default_organization_id,
        ),
        organizations=organizations.build(kernel, on_membership_ended=runs.delete_member_drafts),
        projects=projects_module,
        toolchain=toolchain.build(kernel),
        plants=plants_module,
        usage=usage_module,
        runs=run_module,
        agent=agent_module,
        evaluation=evaluation.BenchmarkService(
            kernel, projects_module.projects, run_module, agent_module
        ),
        exports=exports.ExportService(projects_module, plants_module, run_module, agent_module),
        deployments=deployments.build(
            role_for=admin.role_for, projects=projects_module, plants=plants_module, runs=run_module
        ),
    )


def register_jobs(
    queue: TaskiqJobQueue,
    run_queue: TaskiqJobQueue | None = None,
    long_run_queue: TaskiqJobQueue | None = None,
    *,
    settings: Settings | None = None,
) -> None:
    """Every job: the kernel's on ``queue``; verification runs on ``run_queue`` (ADR-0016),
    and long ones on ``long_run_queue`` (ADR-0020). Each defaults to the one before it (tests use
    one in-memory queue)."""
    register_kernel_jobs(queue)
    agent.register_proposals(queue)
    settings = settings or get_settings()
    runs.register_run_jobs(run_queue or queue, settings)
    runs.register_long_run_jobs(long_run_queue or run_queue or queue, settings)
