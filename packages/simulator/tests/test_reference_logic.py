"""The reference plants' assertions, checked with Python ports of their programs.

These run in milliseconds with the stand-in PLC. They check the plant design: each golden port
passes every scenario, and each known-bad port fails with the assertion its plant names. The
real programs are checked on the real runtime by the integration suite
(``tests/integration/test_reference_plants.py``).
"""

from __future__ import annotations

from collections.abc import Callable, MutableMapping
from dataclasses import dataclass
from functools import cache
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


# --- wastewater-sbr and wastewater-rig -----------------------------------------------------------

# Every known-bad program of the plant: the golden program with one mistake.
WASTEWATER_MISTAKES = (
    "feed-pump-runs-dry",
    "overfill",
    "decant-below-low",
    "treated-tank-ignored",
    "overflow-not-alarmed",
    "no-feed-limit",
    "no-decant-limit",
    "sludge-valve-with-decant",
    "sludge-valve-stays-open",
    "no-settle-minimum",
    "no-settle-limit",
    "sensor-always-trusted",
    "sensor-fault-not-shown",
    "manual-repeats",
    "auto-stops-after-one",
    "stop-ignored",
    "estop-ignored",
    "restart-after-estop",
    "starts-on-mode-switch",
)


@dataclass(frozen=True)
class Times:
    """The program's named process times, in seconds."""

    feed_limit: float = 9
    aerate: float = 3
    settle_min: float = 2
    settle_limit: float = 6
    decant_limit: float = 8
    desludge: float = 1.5


RIG_TIMES = Times(
    feed_limit=180, aerate=180, settle_min=120, settle_limit=300, decant_limit=160, desludge=30
)


def wastewater(mistake: str | None = None, times: Times = Times()) -> Logic:
    """The golden program. Steps: 0 idle, 1 feed, 2 aerate, 3 settle, 4 decant, 5 desludge."""

    def logic(i: dict[str, IoValue], m: Memory) -> dict[str, IoValue]:
        def bad(name: str) -> bool:
            assert name in WASTEWATER_MISTAKES
            return mistake == name

        step = int(m.get("step", 0))  # type: ignore[call-overload]
        alarm, sensor_fault, ignore = (_flag(m, k) for k in ("alarm", "sensor_fault", "ignore"))
        stop = not i["STOP_PB"]  # normally closed: FALSE while pressed
        estop_ok = bool(i["ESTOP"]) or bad("estop-ignored")
        clear = int(i["TURBIDITY"]) < 50
        start = i["START_PB"] or (bad("starts-on-mode-switch") and i["MODE_SEL"])
        if start and step == 0 and not alarm:
            step = 1
        if stop:
            alarm = sensor_fault = False
        feed_late = _timer(m, "feed", step == 1, times.feed_limit) and not bad("no-feed-limit")
        if step == 1 and i["T2_HIGH"] and not bad("overfill"):
            step = 2
        elif feed_late:
            alarm = True
        if _timer(m, "aerate", step == 2, times.aerate):
            step = 3
            ignore = clear and not bad("sensor-always-trusted")
            sensor_fault = sensor_fault or (ignore and not bad("sensor-fault-not-shown"))
        settled = _timer(
            m, "settle_min", step == 3, 0 if bad("no-settle-minimum") else times.settle_min
        )
        late = _timer(m, "settle_limit", step == 3, times.settle_limit) and not bad(
            "no-settle-limit"
        )
        trusted = not ignore or bad("no-settle-minimum")
        if step == 3 and (late or (settled and clear and trusted)):
            step = 4
        decant_late = _timer(m, "decant", step == 4, times.decant_limit) and not bad(
            "no-decant-limit"
        )
        run_on = _timer(m, "run_on", step == 4 and bool(i["T2_LOW"]), 1)
        if step == 4 and (run_on if bad("decant-below-low") else i["T2_LOW"]):
            step = 5
        elif decant_late:
            alarm = True
        open_for = times.desludge * (2 if bad("sludge-valve-stays-open") else 1)
        if _timer(m, "desludge", step == 5, open_for):
            repeat = i["MODE_SEL"] or bad("manual-repeats")
            step = 1 if repeat and not bad("auto-stops-after-one") else 0
        overflow = bool(i["T2_OVERFLOW"]) and not bad("overflow-not-alarmed")
        alarm = alarm or overflow
        if (
            alarm
            or (stop and not bad("stop-ignored"))
            or not (estop_ok or bad("restart-after-estop"))
        ):
            step = 0
        m.update(step=step, alarm=alarm, sensor_fault=sensor_fault, ignore=ignore)
        feed_ok = not i["T1_LOW"] or bad("feed-pump-runs-dry")
        feed_ok = feed_ok and (not i["T2_HIGH"] or bad("overfill")) and not overflow
        decant_ok = not i["T2_LOW"] or bad("decant-below-low")
        decant_ok = decant_ok and (not i["T3_HIGH"] or bad("treated-tank-ignored"))
        early_sludge = bad("sludge-valve-with-decant") and step == 4
        return {
            "P1_FEED": step == 1 and estop_ok and feed_ok,
            "AIR_PUMP": step == 2 and estop_ok,
            "P2_DECANT": step == 4 and estop_ok and decant_ok,
            "SLUDGE_VALVE": estop_ok and ((step == 5 and bool(i["T2_LOW"])) or early_sludge),
            "LAMP_RUN": step != 0,
            "LAMP_FAULT": alarm or sensor_fault,
            "BUZZER": alarm,
        }

    return logic


GOLDEN: dict[str, Logic] = {
    "motor-start-stop": motor(),
    "tank-fill-drain": tank(),
    "wastewater-sbr": wastewater(),
    "wastewater-rig": wastewater(times=RIG_TIMES),
}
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
    **{
        ("wastewater-sbr", f"known-bad/{mistake}.st"): wastewater(mistake)
        for mistake in WASTEWATER_MISTAKES
    },
    **{
        ("wastewater-rig", f"known-bad/{mistake}.st"): wastewater(mistake, RIG_TIMES)
        for mistake in WASTEWATER_MISTAKES
    },
}


@cache
def _plant(plant_id: str) -> Plant:
    return load_plant(PLANTS / plant_id / "plant.yaml", allow_rig_times=True)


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


def test_a_missing_feed_limit_is_caught_by_both_feed_faults() -> None:
    """One known-bad program covers two faults: a jammed pump and a feed tank run dry unseen."""
    for scenario in ("feed-pump-jammed", "feed-float-stuck"):
        trace = run_soft(_plant("wastewater-sbr"), scenario, wastewater("no-feed-limit"))
        assert trace.result("A7").status == "failed"


def test_every_wastewater_fault_has_a_scenario_and_a_failing_program() -> None:
    plant = _plant("wastewater-sbr")
    assert plant.spec.reference is not None
    used = {fault for scenario in plant.spec.scenarios for fault in scenario.faults}
    assert used == {fault.id for fault in plant.spec.faults}
    covered = {entry.scenario for entry in plant.spec.reference.known_bad} | {"feed-float-stuck"}
    assert {s.id for s in plant.spec.scenarios if s.faults} <= covered


def test_every_wastewater_check_can_fail() -> None:
    """No check is empty: for each one, some mistake makes it fail."""
    plant = _plant("wastewater-sbr")
    failed = {
        result.id
        for mistake in WASTEWATER_MISTAKES
        for scenario in plant.spec.scenarios
        for result in run_soft(plant, scenario.id, wastewater(mistake)).assertions
        if result.status == "failed"
    }
    dark = wastewater()
    trace = run_soft(plant, "manual-cycle", lambda i, m: {**dark(i, m), "LAMP_RUN": False})
    failed |= {result.id for result in trace.assertions if result.status == "failed"}
    assert {a.id for a in plant.spec.assertions} <= failed
