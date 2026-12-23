"""The engine: schedule, faults, sampling order and the trace it produces."""

from __future__ import annotations

import json
from collections.abc import MutableMapping
from pathlib import Path
from typing import Any

import pytest
import yaml
from jsonschema import Draft202012Validator

from aiplc_simulator.engine import SimulationEngine, image_for
from aiplc_simulator.loader import Plant, load_plant_document
from aiplc_simulator.testing import run_soft

ROOT = Path(__file__).parents[3]
IoValue = bool | int


def plant(name: str = "valid-tank.yaml", **changes: Any) -> Plant:
    document = yaml.safe_load((ROOT / "schemas/examples/plant" / name).read_text())
    document.update(changes)
    return load_plant_document(document)


def idle(_: dict[str, IoValue], __: MutableMapping[str, object]) -> dict[str, IoValue]:
    return {}


def follow_start(inputs: dict[str, IoValue], _: MutableMapping[str, object]) -> dict[str, IoValue]:
    return {"MOTOR": inputs["START_PB"]}


def edges(values: list[bool | int | float]) -> list[tuple[int, bool | int | float]]:
    return [(i, values[i]) for i in range(1, len(values)) if values[i] != values[i - 1]]


def test_samples_cover_the_scenario_at_the_step() -> None:
    trace = run_soft(plant("valid-minimal.yaml"), "normal", idle)
    assert trace.step_ms == 50
    assert trace.duration_ms == 10_000
    assert len(trace.t_ms) == 200
    assert trace.t_ms[:3] == [0, 50, 100]
    assert all(len(signal.values) == 200 for signal in trace.signals)


def test_press_actions_set_and_release_operator_inputs() -> None:
    trace = run_soft(plant("valid-minimal.yaml"), "normal", follow_start)
    # START at 2 s held 0.5 s; STOP at 6 s.
    assert edges(trace.signal("START_PB").values) == [(40, True), (50, False)]
    assert [(e.t_ms, e.signal, e.value) for e in trace.events if e.type == "action"] == [
        (2000, "START_PB", True),
        (2500, "START_PB", False),
        (6000, "STOP_PB", True),
        (6500, "STOP_PB", False),
    ]


def test_outputs_appear_one_sample_after_the_input_with_one_step_latency() -> None:
    trace = run_soft(plant("valid-minimal.yaml"), "normal", follow_start, latency_steps=1)
    assert edges(trace.signal("MOTOR").values) == [(41, True), (51, False)]
    slower = run_soft(plant("valid-minimal.yaml"), "normal", follow_start, latency_steps=3)
    assert edges(slower.signal("MOTOR").values) == [(43, True), (53, False)]


def test_signals_are_io_then_states_with_sources() -> None:
    trace = run_soft(plant(), "normal", idle)
    names = [signal.name for signal in trace.signals]
    assert names[:8] == [
        "START_PB",
        "ESTOP",
        "LS_HIGH",
        "LS_LOW",
        "LEVEL",
        "INLET",
        "DRAIN",
        "ALARM",
    ]
    assert names[8:11] == ["T1.level_l", "T1.level_pct", "T1.overflow"]
    sources = {signal.name: (signal.kind, signal.source, signal.type) for signal in trace.signals}
    assert sources["START_PB"] == ("input", "operator", "BOOL")
    assert sources["LS_HIGH"] == ("input", "plant", "BOOL")
    assert sources["LEVEL"] == ("input", "plant", "INT")
    assert sources["DRAIN"] == ("output", "plc", "BOOL")
    assert sources["T1.level_pct"] == ("state", "plant", "REAL")
    assert trace.signal("LEVEL").iec_location == "%IW0"
    assert trace.signal("T1.level_pct").unit == "%"


def test_an_active_low_estop_reads_released_by_default() -> None:
    trace = run_soft(plant(), "normal", idle)
    assert set(trace.signal("ESTOP").values) == {True}


def test_stuck_sensor_overrides_the_plant() -> None:
    def fill(_: dict[str, IoValue], __: MutableMapping[str, object]) -> dict[str, IoValue]:
        return {"INLET": True}

    trace = run_soft(plant(), "stuck-high", fill)
    assert trace.signal("T1.level_pct").values[-1] > 90
    assert set(trace.signal("LS_HIGH").values) == {False}
    assert trace.signal("LS_HIGH").faulted
    assert not trace.signal("LS_LOW").faulted
    # The switch's own state still shows what the tag should have read (trace-format.md §7).
    assert trace.signal("LS_HIGH").actual_signal == "LSH.active"
    assert True in trace.signal("LSH.active").values
    assert [s.name for s in trace.signals if s.actual_signal] == ["LS_HIGH"]
    assert trace.events[0].model_dump() == {"t_ms": 0, "type": "fault_on", "fault": "stuck-high"}


def test_sensor_failure_reads_the_raw_limit_from_its_start() -> None:
    tank = plant(
        scenarios=[
            {"id": "normal", "description": "x", "duration_s": 10, "faults": ["level-wire-break"]}
        ]
    )
    trace = run_soft(tank, "normal", idle)
    level = trace.signal("LEVEL").values
    assert 950 <= level[99] <= 1050  # 10 L in 100 L (0..10000), with ±0.5 % noise
    assert set(level[100:]) == {0}  # wire break from 5 s
    assert trace.signal("LEVEL").faulted
    # Raw register vs engineering units: no exact state to show (trace-format.md §7).
    assert all(signal.actual_signal is None for signal in trace.signals)


def test_jammed_actuator_freezes_the_component() -> None:
    tank = plant(
        scenarios=[
            {"id": "normal", "description": "x", "duration_s": 10, "faults": ["pump-jammed"]}
        ]
    )

    def drain(_: dict[str, IoValue], __: MutableMapping[str, object]) -> dict[str, IoValue]:
        return {"DRAIN": True}

    trace = run_soft(tank, "normal", drain)
    assert set(trace.signal("P1.running").values) == {False}
    assert trace.signal("T1.level_l").values[-1] == 10
    assert trace.signal("P1.running").faulted
    assert all(signal.actual_signal is None for signal in trace.signals)


def test_estop_fault_presses_and_releases() -> None:
    tank = plant(
        scenarios=[
            {"id": "normal", "description": "x", "duration_s": 15, "faults": ["estop-press"]}
        ]
    )
    trace = run_soft(tank, "normal", idle)
    # Active-low E-stop: pressed reads FALSE from 8 s for 3 s.
    assert edges(trace.signal("ESTOP").values) == [(160, False), (220, True)]
    assert [(e.t_ms, e.type) for e in trace.events] == [(8000, "fault_on"), (11000, "fault_off")]
    assert all(signal.actual_signal is None for signal in trace.signals)


def test_a_stuck_feedback_contact_names_no_actual_signal() -> None:
    """Run feedback lags ``running`` by its delay, so it has no exact state (trace-format.md §7)."""
    document = yaml.safe_load((ROOT / "plants/motor-start-stop/plant.yaml").read_text())
    document["faults"].append(
        {
            "id": "stuck-feedback",
            "type": "stuck_sensor",
            "description": "Run feedback stuck at FALSE.",
            "target": "RUN_FB",
            "value": False,
        }
    )
    document["scenarios"] = [
        {"id": "normal", "description": "x", "duration_s": 10, "faults": ["stuck-feedback"]}
    ]
    document["assertions"] = []
    document.pop("reference", None)
    trace = run_soft(load_plant_document(document), "normal", idle)
    assert trace.signal("RUN_FB").faulted
    assert all(signal.actual_signal is None for signal in trace.signals)


def test_the_seed_makes_noise_reproducible() -> None:
    first = run_soft(plant(), "normal", idle, seed=3)
    again = run_soft(plant(), "normal", idle, seed=3)
    other = run_soft(plant(), "normal", idle, seed=4)
    assert first.signal("LEVEL").values == again.signal("LEVEL").values
    assert first.signal("LEVEL").values != other.signal("LEVEL").values
    assert first.provenance.seed == 3


def test_the_engine_refuses_to_step_past_the_end() -> None:
    minimal = plant("valid-minimal.yaml")
    engine = SimulationEngine(minimal, "normal", image_for(minimal))
    engine.prime()
    while not engine.done:
        engine.step()
    with pytest.raises(RuntimeError):
        engine.step()


def test_first_action_index() -> None:
    minimal = plant("valid-minimal.yaml")
    assert SimulationEngine(minimal, "normal", image_for(minimal)).first_action_index == 40


def test_the_trace_validates_against_the_schema() -> None:
    trace = run_soft(plant(), "stuck-high", follow_start_tank)
    schema = json.loads((ROOT / "schemas/trace.schema.json").read_text())
    validator = Draft202012Validator(schema)
    errors = list(validator.iter_errors(trace.model_dump(mode="json")))  # pyright: ignore[reportUnknownMemberType]
    assert not errors, [error.message for error in errors[:5]]


def follow_start_tank(
    inputs: dict[str, IoValue], memory: MutableMapping[str, object]
) -> dict[str, IoValue]:
    running = bool(memory.get("running")) or bool(inputs["START_PB"])
    memory["running"] = running
    return {"INLET": running and not inputs["LS_HIGH"]}


def test_results_and_outcome() -> None:
    trace = run_soft(plant("valid-minimal.yaml"), "normal", follow_start)
    ids = [result.id for result in trace.assertions]
    assert ids == ["A1", "SR-ESTOP", "SR-STARTUP"]
    assert trace.outcome == "passed"
    assert [result.fixed for result in trace.assertions] == [False, True, True]
    lazy = run_soft(plant("valid-minimal.yaml"), "normal", idle)
    assert lazy.outcome == "failed"
    assert lazy.result("A1").status == "failed"


def test_provenance_records_timing_and_versions() -> None:
    minimal = plant("valid-minimal.yaml")
    trace = run_soft(minimal, "normal", idle)
    assert trace.provenance.plant_version == minimal.version == trace.plant.version
    assert trace.provenance.timing.estop_budget_ms == 150
    assert trace.stats.scan_count is None


# --- added in B7 -------------------------------------------------------------------------------


def test_pressing_a_normally_closed_button_reads_false() -> None:
    trace = run_soft(plant("valid-settling.yaml"), "normal", idle)
    assert trace.signal("STOP_PB").values[0] is True
    assert edges(trace.signal("STOP_PB").values) == [(160, False), (170, True)]
    assert edges(trace.signal("START_PB").values) == [(40, True), (50, False)]


def test_a_scenario_starts_from_its_own_inputs_and_levels() -> None:
    settling = plant("valid-settling.yaml")
    normal = run_soft(settling, "normal", idle)
    auto = run_soft(settling, "auto-low-feed", idle)
    assert normal.signal("MODE_SEL").values[0] is False
    assert set(auto.signal("MODE_SEL").values) == {True}
    assert normal.signal("T1.level_l").values[0] == pytest.approx(8.005)
    assert auto.signal("T1.level_l").values[0] == pytest.approx(1.005)
    # A starting value is not an operator action: nothing is logged, and SR-STARTUP waits for START.
    assert [e.signal for e in auto.events if e.type == "action"] == ["START_PB", "START_PB"]
    assert "before 2s" in auto.result("SR-STARTUP").expression


def test_a_machine_that_starts_on_the_mode_switch_fails_sr_startup() -> None:
    def eager(i: dict[str, IoValue], _: MutableMapping[str, object]) -> dict[str, IoValue]:
        return {"FEED": i["MODE_SEL"]}

    settling = plant("valid-settling.yaml")
    assert run_soft(settling, "auto-low-feed", eager).result("SR-STARTUP").status == "failed"
    assert run_soft(settling, "normal", eager).result("SR-STARTUP").status == "passed"


def test_turbidity_follows_the_settling_model_until_its_sensor_fails() -> None:
    def feed(i: dict[str, IoValue], _: MutableMapping[str, object]) -> dict[str, IoValue]:
        return {"FEED": not i["T2_HIGH"], "AIR": True}

    settling = plant("valid-settling.yaml")
    healthy = run_soft(settling, "normal", feed)
    reading, actual = healthy.signal("TURBIDITY").values, healthy.signal("T2.turbidity_ntu").values
    assert max(reading) > 390
    assert all(abs(r - a) <= 1.5 for r, a in zip(reading, actual, strict=True))
    failed = run_soft(settling, "auto-low-feed", feed)
    assert set(failed.signal("TURBIDITY").values) == {0}
    assert failed.signal("TURBIDITY").faulted
    assert not any(failed.signal("AP1.running").values)
    assert failed.signal("AP1.running").faulted
