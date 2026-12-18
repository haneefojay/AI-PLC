"""The API's long-lived services that have not moved to a module yet."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_core.projects import ProjectService


@dataclass
class Services:
    projects: ProjectService


def build_services(kernel: Kernel) -> Services:
    return Services(projects=ProjectService())
