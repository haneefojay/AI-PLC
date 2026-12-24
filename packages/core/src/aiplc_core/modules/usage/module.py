"""Build the usage module: quota defaults from the kernel's settings."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.modules.usage.service import UsageKey, UsageService


@dataclass(frozen=True)
class UsageModule:
    usage: UsageService


def build(kernel: Kernel) -> UsageModule:
    settings = kernel.settings
    return UsageModule(
        usage=UsageService(
            {
                UsageKey.RUNS_CONCURRENT: settings.runs_concurrent_limit,
                UsageKey.RUNS_DAILY: settings.runs_daily_limit,
                UsageKey.LONG_RUNS_CONCURRENT: settings.long_runs_concurrent_limit,
            }
        )
    )
