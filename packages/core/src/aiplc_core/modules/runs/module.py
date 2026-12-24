"""Build the runs module: programs, runs, reports and traces."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.modules.plants import PlantsModule
from aiplc_core.modules.projects import ProjectsModule
from aiplc_core.modules.runs.drafts import DraftService
from aiplc_core.modules.runs.internals import InternalValuesStore
from aiplc_core.modules.runs.programs import ProgramService
from aiplc_core.modules.runs.report import ReportService
from aiplc_core.modules.runs.service import RunService
from aiplc_core.modules.runs.traces import TraceStore
from aiplc_core.modules.usage import UsageModule


@dataclass(frozen=True)
class RunsModule:
    programs: ProgramService
    drafts: DraftService
    runs: RunService
    reports: ReportService
    traces: TraceStore
    internals: InternalValuesStore


def build(
    kernel: Kernel, *, projects: ProjectsModule, plants: PlantsModule, usage: UsageModule
) -> RunsModule:
    programs = ProgramService(projects.projects)
    return RunsModule(
        programs=programs,
        drafts=DraftService(projects.projects),
        runs=RunService(
            programs=programs,
            projects=projects.projects,
            plants=plants.registry,
            usage=usage.usage,
            time_limit_cap_seconds=kernel.settings.run_time_limit_max_seconds,
            long_time_limit_cap_seconds=kernel.settings.long_run_time_limit_max_seconds,
        ),
        reports=ReportService(programs),
        traces=TraceStore(),
        internals=InternalValuesStore(),
    )
