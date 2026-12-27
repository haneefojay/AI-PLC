"""Runs module: program versions, verification runs, events and reports (docs/specs/runs.md,
ADR-0016). This file is its public interface (ADR-0017 rule 2).

The API routers serve members; the run worker builds a ``RunExecutor`` with a
``SandboxManager`` and runs ``runs.execute`` and the maintenance steps.
"""

from aiplc_core.modules.runs import (
    maintenance,
    models,  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the tables
)
from aiplc_core.modules.runs.api import programs_router, router, usage_router
from aiplc_core.modules.runs.drafts import delete_member_drafts
from aiplc_core.modules.runs.events import Outbox
from aiplc_core.modules.runs.executor import Compile, ExecutorConfig, RunExecutor, SandboxStarter
from aiplc_core.modules.runs.hooks import AgentProgram, AgentStopError
from aiplc_core.modules.runs.jobs import (
    RunJobContext,
    register_long_run_jobs,
    register_run_jobs,
)
from aiplc_core.modules.runs.models import (
    OWN_PLANT,
    SCRIPTED_PROVIDER,
    FailureCategory,
    ProgramOrigin,
    ProgramVersion,
    Run,
    RunMode,
    RunStatus,
)
from aiplc_core.modules.runs.module import RunsModule, build
from aiplc_core.modules.runs.report import DRAFT_LABEL
from aiplc_core.modules.runs.sandbox import RunTls, SandboxConfig, SandboxManager, installation_id
from aiplc_core.modules.runs.schemas import ReportCompile, ReportFailure
from aiplc_core.modules.runs.service import EXECUTE_JOB, plan_for
from aiplc_core.modules.runs.ws import events_router

from . import account as account
from .metrics import metrics as metrics

__all__ = [
    "DRAFT_LABEL",
    "EXECUTE_JOB",
    "OWN_PLANT",
    "SCRIPTED_PROVIDER",
    "AgentProgram",
    "AgentStopError",
    "Compile",
    "ExecutorConfig",
    "FailureCategory",
    "Outbox",
    "ProgramOrigin",
    "ProgramVersion",
    "ReportCompile",
    "ReportFailure",
    "Run",
    "RunExecutor",
    "RunJobContext",
    "RunMode",
    "RunStatus",
    "RunTls",
    "RunsModule",
    "SandboxConfig",
    "SandboxManager",
    "SandboxStarter",
    "build",
    "delete_member_drafts",
    "events_router",
    "installation_id",
    "maintenance",
    "plan_for",
    "programs_router",
    "register_long_run_jobs",
    "register_run_jobs",
    "router",
    "usage_router",
]
