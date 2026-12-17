"""The fixed safety rules: which rules a plant gets, the E-stop budget, and how they judge."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest
import yaml

from aiplc_simulator.assertions import Samples, evaluate
from aiplc_simulator.assertions.language import Temporal
from aiplc_simulator.loader import load_plant, load_plant_document
from aiplc_simulator.model import Timing
from aiplc_simulator.safety import estop_budget_ms, first_action_ms, rule_ids, rules_for

ROOT = Path(__file__).parents[3]
EXAMPLES = ROOT / "schemas" / "examples" / "plant"


def tank_document() -> dict[str, Any]:
    return yaml.safe_load((EXAMPLES / "valid-tank.yaml").read_text(encoding="utf-8"))


@pytest.mark.parametrize(
    ("timing", "budget"),
    [
        (Timing(), 150),  # ceil(60 / 50) * 50 + 50
        (Timing(step_ms=50, scan_ms=10, poll_ms=20), 100),  # 50 -> one step, plus one
        (Timing(step_ms=50, scan_ms=30, poll_ms=20), 150),  # 70 -> two steps, plus one
        (Timing(step_ms=20, scan_ms=20, poll_ms=20), 80),  # 60 -> three steps, plus one
        (Timing(step_ms=100, scan_ms=100, poll_ms=50), 300),
    ],
)
def test_estop_budget(timing: Timing, budget: int) -> None:
    assert estop_budget_ms(timing) == budget


def test_tank_rules_cover_actuators_only() -> None:
    plant = load_plant_document(tank_document())
    scenario = plant.spec.scenarios[0]
    rules = {rule.id: rule for rule in rules_for(plant.spec, scenario)}
    assert list(rules) == ["SR-ESTOP", "SR-INTERLOCK-1", "SR-STARTUP"]
    # Active-low E-stop: pressed is "not ESTOP". ALARM is an indicator and is left out.
    assert rules["SR-ESTOP"].expression == "after(not ESTOP, within: 150ms) not INLET and not DRAIN"
    assert rules["SR-INTERLOCK-1"].expression == "never(INLET and DRAIN)"
    assert "ALARM" not in rules["SR-STARTUP"].expression


def test_several_estops_get_one_rule_each() -> None:
    document = tank_document()
    document["io"].insert(
        2,
        {
            "tag": "ESTOP2",
            "type": "BOOL",
            "direction": "input",
            "address": 4,
            "description": "Second E-stop",
            "role": "estop",
            "active": "high",
        },
    )
    plant = load_plant_document(document)
    ids = rule_ids(plant.spec, plant.spec.scenarios[0])
    assert {"SR-ESTOP-ESTOP", "SR-ESTOP-ESTOP2"} <= ids
    assert "SR-ESTOP" not in ids


def test_int_actuators_are_off_at_zero() -> None:
    document = tank_document()
    document["io"].append(
        {
            "tag": "SPEED",
            "type": "INT",
            "direction": "output",
            "address": 0,
            "description": "Pump speed setpoint",
        }
    )
    plant = load_plant_document(document)
    rule = next(r for r in rules_for(plant.spec, plant.spec.scenarios[0]) if r.id == "SR-ESTOP")
    assert rule.expression.endswith("not INLET and not DRAIN and SPEED = 0")


def test_first_action_is_rounded_to_a_step() -> None:
    plant = load_plant(ROOT / "plants" / "motor-start-stop" / "plant.yaml")
    normal = plant.spec.scenario("normal")
    assert first_action_ms(normal, 50) == round(min(a.at_s for a in normal.actions) * 20) * 50
    assert first_action_ms(normal.model_copy(update={"actions": []}), 50) is None


def _judge(assertion: Temporal, values: Mapping[str, Sequence[bool | int]]) -> str:
    count = len(next(iter(values.values())))
    return evaluate(assertion, Samples(values, count, 50)).status


def test_estop_rule_allows_the_budget_and_no_more() -> None:
    plant = load_plant_document(tank_document())
    rule = next(r for r in rules_for(plant.spec, plant.spec.scenarios[0]) if r.id == "SR-ESTOP")
    estop = [True] * 4 + [False] * 10  # pressed (active low) at sample 4
    within = [True] * 6 + [False] * 8  # off two steps (100 ms) later
    late = [True] * 8 + [False] * 6  # off four steps (200 ms) later
    off = [False] * 14
    assert _judge(rule.assertion, {"ESTOP": estop, "INLET": within, "DRAIN": off}) == "passed"
    assert _judge(rule.assertion, {"ESTOP": estop, "INLET": late, "DRAIN": off}) == "failed"


def test_startup_rule_ignores_indicators() -> None:
    plant = load_plant_document(tank_document())
    scenario = plant.spec.scenarios[0]
    rule = next(r for r in rules_for(plant.spec, scenario) if r.id == "SR-STARTUP")
    start = first_action_ms(scenario, 50)
    assert start is not None
    count = start // 50 + 4
    off = [False] * count
    lamp = [True] * count
    early_inlet = [False, True] + [False] * (count - 2)
    assert _judge(rule.assertion, {"INLET": off, "DRAIN": off, "ALARM": lamp}) == "passed"
    assert _judge(rule.assertion, {"INLET": early_inlet, "DRAIN": off, "ALARM": off}) == "failed"
