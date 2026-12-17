"""The catalogue of plants in ``plants/`` and their committed reference traces."""

from __future__ import annotations

import os
from functools import cached_property
from pathlib import Path

from aiplc_simulator.errors import PlantNotFoundError
from aiplc_simulator.loader import Plant, load_plant
from aiplc_simulator.trace import Trace

DEFAULT_PLANTS_DIR = Path(__file__).parents[4] / "plants"
PLANTS_DIR_ENV = "AIPLC_PLANTS_DIR"


def default_plants_dir() -> Path:
    configured = os.environ.get(PLANTS_DIR_ENV)
    return Path(configured) if configured else DEFAULT_PLANTS_DIR


def reference_trace_path(plant: Plant, scenario_id: str) -> Path:
    if plant.directory is None:
        raise PlantNotFoundError(f"Plant {plant.id!r} has no directory.")
    return plant.directory / "reference" / f"{scenario_id}.trace.json"


class PlantRegistry:
    """Loads every ``<dir>/*/plant.yaml`` once and serves plants and reference traces.

    Reference plants are trusted files in the repository; any of them failing to load is a bug
    and raises at start-up rather than hiding the plant.
    """

    def __init__(self, directory: Path | None = None) -> None:
        self.directory = directory or default_plants_dir()

    @cached_property
    def _plants(self) -> dict[str, Plant]:
        plants: dict[str, Plant] = {}
        for path in sorted(self.directory.glob("*/plant.yaml")):
            plant = load_plant(path)
            plants[plant.id] = plant
        return plants

    def plants(self) -> list[Plant]:
        return list(self._plants.values())

    def get(self, plant_id: str) -> Plant:
        plant = self._plants.get(plant_id)
        if plant is None:
            raise PlantNotFoundError(f"There is no plant {plant_id!r}.")
        return plant

    def reference_trace(self, plant_id: str, scenario_id: str) -> Trace:
        plant = self.get(plant_id)
        if scenario_id not in {scenario.id for scenario in plant.spec.scenarios}:
            raise PlantNotFoundError(f"Plant {plant_id!r} has no scenario {scenario_id!r}.")
        path = reference_trace_path(plant, scenario_id)
        if not path.is_file():
            raise PlantNotFoundError(
                f"Plant {plant_id!r} has no reference trace for scenario {scenario_id!r}."
            )
        return Trace.model_validate_json(path.read_text(encoding="utf-8"))
