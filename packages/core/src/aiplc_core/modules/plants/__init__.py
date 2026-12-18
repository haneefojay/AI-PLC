"""Plants module: the reference plant catalogue and traces through ``aiplc_simulator``
(docs/specs/plants.md). This file is its public interface (ADR-0017 rule 2).
"""

from aiplc_core.modules.plants.api import router
from aiplc_core.modules.plants.errors import ENGINE_ERRORS, simulator_errors, to_app_error
from aiplc_core.modules.plants.module import PlantsModule, build
from aiplc_core.modules.plants.reference import reference_toolchain

__all__ = [
    "ENGINE_ERRORS",
    "PlantsModule",
    "build",
    "reference_toolchain",
    "router",
    "simulator_errors",
    "to_app_error",
]
