"""The Modbus link (I/O map to runtime device) and the plant registry."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from aiplc_simulator.errors import PlantNotFoundError
from aiplc_simulator.link import io_points, plant_device
from aiplc_simulator.loader import load_plant
from aiplc_simulator.registry import PLANTS_DIR_ENV, PlantRegistry, default_plants_dir

PLANTS = Path(__file__).parents[3] / "plants"


def test_tank_io_points_use_one_block_per_table() -> None:
    plant = load_plant(PLANTS / "tank-fill-drain" / "plant.yaml")
    blocks = {(p.function_code, p.iec_location, p.offset, p.length) for p in io_points(plant)}
    assert blocks == {
        (2, "%IX0.0", 0, 5),  # START_PB .. LS_LOW
        (15, "%QX0.0", 0, 3),  # INLET, DRAIN, ALARM
        (4, "%IW0", 0, 1),  # LEVEL
        (16, "%QW0", 0, 1),  # HMI_LEVEL
    }
    assert {p.cycle_time_ms for p in io_points(plant)} == {plant.spec.timing.poll_ms}


def test_motor_device_has_no_register_blocks() -> None:
    plant = load_plant(PLANTS / "motor-start-stop" / "plant.yaml")
    device = plant_device(plant, host="host.docker.internal", port=5020)
    assert device.host == "host.docker.internal"
    assert device.port == 5020
    assert [p.function_code for p in device.io_points] == [2, 15]


def test_registry_lists_the_reference_plants() -> None:
    registry = PlantRegistry(PLANTS)
    assert [plant.id for plant in registry.plants()] == [
        "motor-start-stop",
        "tank-fill-drain",
        "wastewater-rig",
        "wastewater-sbr",
    ]
    assert registry.get("tank-fill-drain").spec.name


def test_registry_unknown_plant_and_scenario() -> None:
    registry = PlantRegistry(PLANTS)
    with pytest.raises(PlantNotFoundError):
        registry.get("no-such-plant")
    with pytest.raises(PlantNotFoundError):
        registry.reference_trace("motor-start-stop", "no-such-scenario")


def test_registry_missing_reference_trace(tmp_path: Path) -> None:
    shutil.copytree(PLANTS / "motor-start-stop", tmp_path / "motor-start-stop")
    shutil.rmtree(tmp_path / "motor-start-stop" / "reference", ignore_errors=True)
    with pytest.raises(PlantNotFoundError, match="no reference trace"):
        PlantRegistry(tmp_path).reference_trace("motor-start-stop", "normal")


def test_plants_dir_can_be_configured(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv(PLANTS_DIR_ENV, str(tmp_path))
    assert default_plants_dir() == tmp_path
    assert PlantRegistry().plants() == []
