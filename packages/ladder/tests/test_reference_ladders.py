"""The reference ladders on their plants, without a runtime, and the shared power-flow vectors.

The interpreter stands in for the PLC here; ``integration/test_reference_ladders.py`` runs the
compiled programs on the real compiler and runtime.
"""

from __future__ import annotations

import json
import runpy
from collections.abc import MutableMapping
from pathlib import Path
from typing import Any

import pytest

from aiplc_core.modules.agent.bench import bench
from aiplc_ladder import LadderIoPoint, LadderModel, parse_ladder, validate
from aiplc_ladder.testing import LadderInterpreter
from aiplc_simulator.loader import Plant
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.testing import IoValue, Logic, run_soft

ROOT = Path(__file__).parents[3]
EXAMPLES = ROOT / "schemas/examples"
REGISTRY = PlantRegistry(ROOT / "plants")
PLANT_IDS = ["motor-start-stop", "tank-fill-drain", "wastewater-sbr"]
STEP_MS = 50


def _read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _soft(model: LadderModel) -> Logic:
    """The model as a stand-in PLC that scans once per simulation step."""

    def logic(
        inputs: dict[str, IoValue], memory: MutableMapping[str, object]
    ) -> dict[str, IoValue]:
        interpreter = memory.setdefault("plc", LadderInterpreter(model))
        assert isinstance(interpreter, LadderInterpreter)
        scan = memory.get("scan", 0)
        assert isinstance(scan, int)
        memory["scan"] = scan + 1
        return interpreter.scan(inputs, scan * STEP_MS)

    return logic


def _failed(plant: Plant, scenario: str, model: LadderModel) -> set[str]:
    trace = run_soft(plant, scenario, _soft(model))
    return {result.id for result in trace.assertions if result.status != "passed"}


def _io(plant: Plant) -> list[LadderIoPoint]:
    points = [
        LadderIoPoint.model_validate(
            {
                "tag": p.tag,
                "type": p.type,
                "direction": p.direction,
                "address": p.address,
                "class": ("actuator" if p.is_actuator else "indicator")
                if p.direction == "output"
                else None,
            }
        )
        for p in plant.spec.io
    ]
    # The compiler writes the same addresses as the simulator's I/O map.
    assert [p.location for p in points] == [p.iec_location for p in plant.spec.io]
    return points


@pytest.mark.parametrize("plant_id", PLANT_IDS)
def test_golden_ladders_pass_every_scenario(plant_id: str) -> None:
    plant = REGISTRY.get(plant_id)
    model = parse_ladder(_read(ROOT / "plants" / plant_id / "golden.ladder.json"))
    assert validate(model, _io(plant)) == []
    failed = {s.id: _failed(plant, s.id, model) for s in plant.spec.scenarios}
    assert failed == {s.id: set() for s in plant.spec.scenarios}


@pytest.mark.parametrize(
    ("plant_id", "file", "scenario", "fails"),
    [
        ("motor-start-stop", "no-latch", "normal", "A2"),
        ("tank-fill-drain", "stuck-switch-ignored", "stuck-high-switch", "A1"),
        ("wastewater-sbr", "sensor-always-trusted", "turbidity-fails-low", "A15"),
    ],
)
def test_known_bad_ladders_fail_their_named_assertion(
    plant_id: str, file: str, scenario: str, fails: str
) -> None:
    plant = REGISTRY.get(plant_id)
    model = parse_ladder(_read(ROOT / f"plants/{plant_id}/known-bad/{file}.ladder.json"))
    assert validate(model, _io(plant)) == []
    assert fails in _failed(plant, scenario, model)


def test_the_batch_sequence_passes_its_bench() -> None:
    plant = bench(_read(EXAMPLES / "io-spec/valid-batch-mixer.json"))
    model = parse_ladder(_read(EXAMPLES / "ladder/valid-batch-mixer.json"))
    assert validate(model, _io(plant)) == []
    assert len(plant.spec.scenarios) == 3
    for scenario in plant.spec.scenarios:
        assert _failed(plant, scenario.id, model) == set()


@pytest.mark.parametrize(
    ("rung", "fails"), [("mix_time", "A6"), ("count_batches", "A8"), ("stop_batch", "A9")]
)
def test_the_bench_notices_a_missing_transition(rung: str, fails: str) -> None:
    plant = bench(_read(EXAMPLES / "io-spec/valid-batch-mixer.json"))
    document = _read(EXAMPLES / "ladder/valid-batch-mixer.json")
    for item in document["rungs"]:
        if item["id"] == rung:
            item["logic"] = {"type": "series", "items": [item["logic"], {"type": "no", "tag": "X"}]}
    document["variables"].append({"name": "X", "type": "BOOL"})
    model = parse_ladder(document)
    failed = {f for s in plant.spec.scenarios for f in _failed(plant, s.id, model)}
    assert fails in failed


def test_the_power_flow_vectors_follow_the_rules() -> None:
    document = _read(EXAMPLES / "ladder-vectors/power-flow.json")
    assert [case["ladder"] for case in document["cases"]] == [
        "valid-batch-mixer.json",
        "valid-every-element.json",
    ]
    for case in document["cases"]:
        interpreter = LadderInterpreter(parse_ladder(_read(EXAMPLES / "ladder" / case["ladder"])))
        seen: dict[str, set[bool]] = {}
        for index, scan in enumerate(case["scans"]):
            interpreter.scan(scan["inputs"], index * case["step_ms"])
            assert interpreter.values == scan["values"], (case["name"], index)
            assert interpreter.power == scan["power"], (case["name"], index)
            for rung, power in interpreter.power.items():
                seen.setdefault(rung, set()).add(power)
        # Every rung with conditions is seen both with and without power.
        constant = {rung for rung, states in seen.items() if len(states) == 1}
        assert constant <= {"show_count", "set_target"}


@pytest.mark.parametrize("name", [*PLANT_IDS, "batch-mixer", "every-element"])
def test_the_web_fixtures_match_the_compiler(name: str) -> None:
    """The web app's ladder fixtures are what the API would answer today."""
    script = runpy.run_path(str(Path(__file__).with_name("regen_web_fixtures.py")))
    stored = (script["FIXTURES"] / f"{name}.json").read_text(encoding="utf-8")
    assert stored == script["fixture"](name), "run regen_web_fixtures.py"
