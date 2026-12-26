"""Replay recorded PLC outputs against the reconstructed v2 graph."""

from collections.abc import MutableMapping
from typing import Any

import pytest

from aiplc_simulator.compare import compare_traces
from aiplc_simulator.components import SensorDrive
from aiplc_simulator.composer import CompositionValidator, topology
from aiplc_simulator.model import Scale
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.testing import run_soft
from aiplc_simulator.trace import Trace


def replay(trace: Trace, tags: list[str]):
    def logic(
        _inputs: dict[str, bool | int], memory: MutableMapping[str, object]
    ) -> dict[str, bool | int]:
        index = int(str(memory.get("index", 0)))
        memory["index"] = index + 1
        return {tag: int(trace.signal(tag).values[index]) for tag in tags}

    return logic


@pytest.mark.parametrize("name", ["motor-start-stop", "tank-fill-drain", "wastewater-sbr"])
def test_equivalent(name: str) -> None:
    registry = PlantRegistry()
    source = registry.get(name)
    doc = dict(source.document, version=2)
    doc.pop("reference", None)
    composed = CompositionValidator.validate(doc)
    tags = [p.tag for p in source.spec.io if p.direction == "output"]
    for scenario in source.spec.scenarios:
        golden = registry.reference_trace(name, scenario.id)
        actual = run_soft(composed, scenario.id, replay(golden, tags), seed=golden.provenance.seed)
        assert actual.plant.version == composed.version != golden.plant.version
        assert compare_traces(golden, actual.model_copy(update={"plant": golden.plant})) == []


def test_components() -> None:
    belt = SensorDrive("C", "RUN", None, 0, sensor="EYE", variable="position")
    heat = SensorDrive(
        "H",
        "RUN",
        None,
        0,
        sensor="TEMP",
        variable="temperature",
        scale=Scale(raw_min=0, raw_max=100, eng_min=0, eng_max=10),
    )
    count = SensorDrive("N", "RUN", None, 0, sensor="COUNT", variable="count")
    for drive in (belt, heat, count):
        for _ in range(20):
            drive.step(0.05, {"RUN": True})
    assert belt.drives() == {"EYE": True}
    assert heat.drives() == {"TEMP": 10}
    assert count.drives() == {"COUNT": 1}
    count.step(1, {})
    count.step(1, {"RUN": True})
    assert count.drives() == {"COUNT": 2}
    heat.step(2, {})
    assert heat.drives() == {"TEMP": 0}


@pytest.mark.parametrize(
    "change",
    [{"type": "code"}, {"bind": {"command": "UNKNOWN"}}, {"params": {"feedback_delay_s": -1}}],
)
def test_invalid(change: dict[str, Any]) -> None:
    doc = dict(PlantRegistry().get("motor-start-stop").document, version=2)
    doc.pop("reference", None)
    doc["components"][0].update(change)
    with pytest.raises(ValueError):
        CompositionValidator.validate(doc)


def test_drain_link_is_part_of_topology() -> None:
    valve = dict(id="V1", type="valve", bind={"command": "DRAIN"})
    original = topology([dict(valve, params={"from": "T1", "flow_lps": 2})])
    assert topology([dict(valve, params={"from": "T1", "flow_lps": 4})]) == original
    assert topology([dict(valve, params={"from": "T2", "flow_lps": 2})]) != original


def test_sensor_alone_cannot_connect_a_tank() -> None:
    doc = dict(PlantRegistry().get("tank-fill-drain").document, version=2)
    doc.pop("reference", None)
    parts = doc["components"]
    parts.append(dict(parts[0], id="T2"))
    valve = next(c for c in parts if c["type"] == "valve")
    # Leave the pump and all sensors on T1. Only the drain connects T2.
    valve["params"].pop("tank")
    valve["params"]["from"] = "T2"
    CompositionValidator.validate(doc)
    valve["params"]["from"] = "T1"
    next(c for c in parts if c["type"] == "level_sensor")["params"]["tank"] = "T2"
    with pytest.raises(ValueError, match="Disconnected"):
        CompositionValidator.validate(doc)
