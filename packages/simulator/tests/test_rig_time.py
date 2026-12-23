"""Plants with real process times (docs/specs/plant-format.md section 13)."""

from __future__ import annotations

import copy
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from aiplc_simulator.loader import PlantDefinitionError, load_plant, load_plant_document
from aiplc_simulator.reference import write_trace
from aiplc_simulator.registry import PlantRegistry, read_reference_trace, reference_trace_path
from aiplc_simulator.rig_time import same_machine_problems

PLANTS = Path(__file__).parents[3] / "plants"
RIG = load_plant(PLANTS / "wastewater-rig" / "plant.yaml", allow_rig_times=True)
BASE = load_plant(PLANTS / "wastewater-sbr" / "plant.yaml")


def _changed(change: Callable[[dict[str, Any]], None]) -> dict[str, Any]:
    document: dict[str, Any] = copy.deepcopy(RIG.document) or {}
    # The loaded document also has derived fields that a definition may not carry.
    for point in document["io"]:
        point.pop("table", None)
        point.pop("iec_location", None)
    change(document)
    return document


def test_the_rig_plant_is_the_same_machine() -> None:
    assert RIG.rig_times and RIG.max_samples == 24_000
    assert not BASE.rig_times and BASE.max_samples == 12_000
    assert same_machine_problems(RIG, BASE) == []


def test_only_repository_plants_may_have_real_process_times() -> None:
    with pytest.raises(PlantDefinitionError, match="only the plants of the repository"):
        load_plant(PLANTS / "wastewater-rig" / "plant.yaml")
    with pytest.raises(PlantDefinitionError):  # without the field, its long scenarios are refused
        load_plant_document(_changed(lambda d: d.pop("rig_time_of")), allow_rig_times=True)


def test_a_scenario_has_at_most_24000_steps() -> None:
    def longer(document: dict[str, Any]) -> None:
        document["timing"]["step_ms"] = 20
        document["scenarios"][0]["duration_s"] = 600

    with pytest.raises(PlantDefinitionError, match="at most 24000 steps"):
        load_plant_document(_changed(longer), allow_rig_times=True)


def _timing(document: dict[str, Any]) -> None:
    document["timing"]["poll_ms"] = 40


def _io(document: dict[str, Any]) -> None:
    document["io"][0]["description"] = "Another button"


def _interlocks(document: dict[str, Any]) -> None:
    document["interlocks"].pop()


def _fault(document: dict[str, Any]) -> None:
    stuck = next(f for f in document["faults"] if f["type"] == "stuck_sensor")
    stuck["value"] = not stuck["value"]


def _scenario_faults(document: dict[str, Any]) -> None:
    next(s for s in document["scenarios"] if s.get("faults"))["faults"] = []


def _fewer_checks(document: dict[str, Any]) -> None:
    document["assertions"].pop()


def _fewer_scenarios(document: dict[str, Any]) -> None:
    rule = next(a for a in document["assertions"] if len(a.get("scenarios", ())) == 3)
    rule["scenarios"].pop()


def _slower_reaction(document: dict[str, Any]) -> None:
    rule = next(a for a in document["assertions"] if "within: 200ms" in a["expression"])
    rule["expression"] = rule["expression"].replace("within: 200ms", "within: 250ms")


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (_timing, "timing: must equal"),
        (_io, "io: must equal"),
        (_interlocks, "interlocks: must equal"),
        (_fault, "faults: must equal"),
        (_scenario_faults, "scenarios: must be those"),
        (_fewer_checks, "assertions: must be those"),
        (_fewer_scenarios, "must be the same check"),
        (_slower_reaction, "may not allow more than 200 ms"),
    ],
)
def test_a_different_machine_is_refused(
    change: Callable[[dict[str, Any]], None], problem: str
) -> None:
    rig = load_plant_document(_changed(change), allow_rig_times=True)
    assert any(problem in found for found in same_machine_problems(rig, BASE))


def test_the_registry_refuses_a_rig_plant_without_its_base(tmp_path: Path) -> None:
    (tmp_path / "wastewater-rig").symlink_to(PLANTS / "wastewater-rig")
    with pytest.raises(PlantDefinitionError, match="there is no plant 'wastewater-sbr'"):
        PlantRegistry(tmp_path).plants()


def test_reference_traces_are_stored_compressed(tmp_path: Path) -> None:
    trace = PlantRegistry(PLANTS).reference_trace("motor-start-stop", "normal")
    path = tmp_path / reference_trace_path(RIG, "manual-cycle").name
    assert path.name == "manual-cycle.trace.json.gz"
    write_trace(trace, path)
    assert path.read_bytes()[:2] == b"\x1f\x8b"
    assert read_reference_trace(path) == trace
