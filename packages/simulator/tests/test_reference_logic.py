"""The reference plants' assertions, checked with Python ports of their programs.

These run in milliseconds with the stand-in PLC. They check the plant design: each golden port
passes every scenario, and each known-bad port fails with the assertion its plant names. The
real programs are checked on the real runtime by the integration suite
(``tests/integration/test_reference_plants.py``).
"""

from __future__ import annotations

from collections.abc import Callable, MutableMapping
from pathlib import Path

import pytest

from aiplc_simulator.loader import Plant, load_plant
from aiplc_simulator.testing import Logic, run_soft

PLANTS = Path(__file__).parents[3] / "plants"
DT = 0.05
IoValue = bool | int
Memory = MutableMapping[str, object]


def _flag(memory: Memory, key: str) -> bool:
    return bool(memory.get(key, False))


def _timer(memory: Memory, key: str, condition: bool, preset_s: float) -> bool:
    """A TON timer advanced by one step."""
    elapsed = float(memory.get(key, 0.0)) + DT if condition else 0.0  # type: ignore[arg-type]
    memory[key] = elapsed
    return elapsed >= preset_s - 1e-9


# --- motor-start-stop ---------------------------------------------------------------------------


def motor(
    *,
    latch: bool = True,
    estop: bool = True,
    separate_request: bool = False,
    feedback_check: bool = True,
    inverted_start: bool = False,
) -> Logic:
    def logic(i: dict[str, IoValue], m: Memory) -> dict[str, IoValue]:
        fault = _flag(m, "fault")
        stop_ok = not i["STOP_PB"] and not fault and (not i["ESTOP"] or not estop)
        if inverted_start:
            running = stop_ok
        elif separate_request:
            request = (
                (bool(i["START_PB"]) or _flag(m, "request")) and not i["STOP_PB"] and not fault
            )
            m["request"] = request
            running = request and not i["ESTOP"]
        else:
            held = _flag(m, "motor") if latch else False
            running = (bool(i["START_PB"]) or held) and stop_ok
        m["motor"] = running
        if feedback_check:
            tripped = _timer(m, "fb", running and not i["RUN_FB"], 2.0)
            fault = (tripped or fault) and not i["ESTOP"]
        m["fault"] = fault
        return {"MOTOR": running, "FAULT": fault}

    return logic


# --- tank-fill-drain ----------------------------------------------------------------------------


def tank(
    *,
    high_stops_fill: bool = True,
    drain_only_when_draining: bool = True,
    backstop: bool = True,
    sensor_alarm: bool = True,
    run_on_s: float = 0.0,
) -> Logic:
    def logic(i: dict[str, IoValue], m: Memory) -> dict[str, IoValue]:
        level = int(i["LEVEL"])
        alarm = _flag(m, "alarm")
        running = _flag(m, "running")
        if not i["ESTOP"] or i["STOP_PB"]:
            running = False
        elif i["START_PB"] and not alarm:
            running = True
        filling = bool(m.get("filling", True))
        low_done = _timer(m, "low", bool(i["LS_LOW"]), run_on_s) if run_on_s else bool(i["LS_LOW"])
        if i["LS_HIGH"] and high_stops_fill:
            filling = False
        elif low_done:
            filling = True
        sensor_fault = _timer(m, "sensor", running and level < 500 and not i["LS_LOW"], 1.0)
        if (backstop and level >= 9200) or (sensor_alarm and sensor_fault):
            alarm = True
        if i["STOP_PB"]:
            alarm = False
        if alarm:
            running = False
        m.update(running=running, filling=filling, alarm=alarm)
        below_backstop = level < 9200 or not backstop
        inlet = running and filling and below_backstop and (not i["LS_HIGH"] or not high_stops_fill)
        if drain_only_when_draining:
            drain = running and not filling and (not i["LS_LOW"] or run_on_s > 0)
        else:
            drain = running and not i["LS_LOW"]
        return {"INLET": inlet, "DRAIN": drain, "ALARM": alarm, "HMI_LEVEL": level // 100}

    return logic


GOLDEN: dict[str, Logic] = {"motor-start-stop": motor(), "tank-fill-drain": tank()}
KNOWN_BAD: dict[tuple[str, str], Logic] = {
    ("motor-start-stop", "known-bad/no-latch.st"): motor(latch=False),
    ("motor-start-stop", "known-bad/estop-ignored.st"): motor(estop=False),
    ("motor-start-stop", "known-bad/restart-after-estop.st"): motor(separate_request=True),
    ("motor-start-stop", "known-bad/no-feedback-fault.st"): motor(feedback_check=False),
    ("motor-start-stop", "known-bad/starts-at-power-up.st"): motor(inverted_start=True),
    ("tank-fill-drain", "known-bad/overfill.st"): tank(high_stops_fill=False),
    ("tank-fill-drain", "known-bad/fill-and-drain.st"): tank(drain_only_when_draining=False),
    ("tank-fill-drain", "known-bad/stuck-switch-ignored.st"): tank(backstop=False),
    ("tank-fill-drain", "known-bad/no-sensor-alarm.st"): tank(sensor_alarm=False),
    ("tank-fill-drain", "known-bad/pump-runs-dry.st"): tank(run_on_s=3.0),
}


def _plant(plant_id: str) -> Plant:
    return load_plant(PLANTS / plant_id / "plant.yaml")


def _golden_cases() -> list[tuple[str, str]]:
    return [(p, s.id) for p in GOLDEN for s in _plant(p).spec.scenarios]


@pytest.mark.parametrize(("plant_id", "scenario"), _golden_cases())
@pytest.mark.parametrize("latency_steps", [1, 2])
def test_golden_port_passes_every_scenario(
    plant_id: str, scenario: str, latency_steps: int
) -> None:
    trace = run_soft(_plant(plant_id), scenario, GOLDEN[plant_id], latency_steps=latency_steps)
    failed = [(r.id, r.failures[0].message) for r in trace.assertions if r.status == "failed"]
    assert trace.outcome == "passed", failed


def test_every_known_bad_program_has_a_port() -> None:
    listed = {
        (plant.id, entry.file)
        for plant in map(_plant, GOLDEN)
        if plant.spec.reference is not None
        for entry in plant.spec.reference.known_bad
    }
    assert listed == set(KNOWN_BAD)


@pytest.mark.parametrize(("plant_id", "file"), sorted(KNOWN_BAD))
def test_known_bad_port_fails_its_named_assertion(plant_id: str, file: str) -> None:
    plant = _plant(plant_id)
    assert plant.spec.reference is not None
    entry = next(e for e in plant.spec.reference.known_bad if e.file == file)
    trace = run_soft(plant, entry.scenario, KNOWN_BAD[(plant_id, file)])
    assert trace.result(entry.fails).status == "failed"
    assert trace.outcome == "failed"


def test_tank_golden_writes_the_level_register() -> None:
    trace = run_soft(_plant("tank-fill-drain"), "normal", GOLDEN["tank-fill-drain"])
    hmi: Callable[[], list[bool | int | float]] = lambda: trace.signal("HMI_LEVEL").values  # noqa: E731
    assert max(hmi()) >= 80
