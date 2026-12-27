"""Usage module: quotas and per-day counters (ADR-0018). This file is its public interface
(ADR-0017 rule 2). It depends only on the kernel; other modules read and consume through it.
"""

from aiplc_core.modules.usage import models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the tables
from aiplc_core.modules.usage.budget import (
    BudgetError,
    BudgetGuard,
    Ceiling,
    require_ai,
    spent_on_benchmark,
)
from aiplc_core.modules.usage.module import UsageModule, build
from aiplc_core.modules.usage.service import (
    Consumed,
    LimitScope,
    UsageKey,
    UsageService,
    next_reset,
    utc_day,
)

from . import account as account
from .metrics import metrics as metrics

__all__ = [
    "BudgetError",
    "BudgetGuard",
    "Ceiling",
    "Consumed",
    "LimitScope",
    "UsageKey",
    "UsageModule",
    "UsageService",
    "build",
    "next_reset",
    "require_ai",
    "spent_on_benchmark",
    "utc_day",
]
