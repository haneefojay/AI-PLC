"""Evaluation module: the benchmark of the agent against a plain baseline (docs/specs/benchmark.md).
This file is its public interface (ADR-0017 rule 2). It sits above the agent module and is the only
caller of the runs module's benchmark path.
"""

from aiplc_core.modules.evaluation import models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the tables
from aiplc_core.modules.evaluation.api import router
from aiplc_core.modules.evaluation.service import (
    BenchmarkRefusedError,
    BenchmarkService,
    BenchmarkStoppedError,
)
from aiplc_core.modules.evaluation.tasks import Task, TaskError, TaskSet

__all__ = [
    "BenchmarkRefusedError",
    "BenchmarkService",
    "BenchmarkStoppedError",
    "Task",
    "TaskError",
    "TaskSet",
    "router",
]
