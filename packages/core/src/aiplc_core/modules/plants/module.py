"""Build the plants module: the reference plant registry."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_core.kernel.app import Kernel
from aiplc_simulator.registry import PlantRegistry


@dataclass(frozen=True)
class PlantsModule:
    registry: PlantRegistry


def build(kernel: Kernel) -> PlantsModule:
    registry = PlantRegistry()
    # Reference plants are trusted files: load and check them now, so a broken one fails start-up.
    registry.plants()
    return PlantsModule(registry=registry)
