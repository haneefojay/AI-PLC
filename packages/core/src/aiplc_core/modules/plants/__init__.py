"""Plants module: the reference plant catalogue and traces through ``aiplc_simulator``
(docs/specs/plants.md). This file is its public interface (ADR-0017 rule 2).
"""

from aiplc_core.modules.plants.api import plant_detail, router
from aiplc_core.modules.plants.compositions import PlantEvent, ProjectPlant
from aiplc_core.modules.plants.errors import ENGINE_ERRORS, simulator_errors, to_app_error
from aiplc_core.modules.plants.module import PlantsModule, build
from aiplc_core.modules.plants.reference import reference_toolchain
from aiplc_core.modules.plants.schemas import PlantDetail

from . import account as account

__all__ = [
    "ENGINE_ERRORS",
    "PlantDetail",
    "PlantEvent",
    "PlantsModule",
    "ProjectPlant",
    "build",
    "plant_detail",
    "reference_toolchain",
    "router",
    "simulator_errors",
    "to_app_error",
]
