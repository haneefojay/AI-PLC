"""Component library v1: each component's behaviour per step (plant-format.md §3)."""

from __future__ import annotations

import math
import random
from pathlib import Path

import pytest
import yaml

from aiplc_simulator.components import (
    AirPump,
    ComponentSet,
    LevelSensor,
    LevelSwitch,
    Motor,
    Pump,
    SettlingTank,
    Tank,
    TurbiditySensor,
    Valve,
)
from aiplc_simulator.loader import load_plant_document
from aiplc_simulator.model import Scale

DT = 0.05
NTU = Scale(raw_min=0, raw_max=1000, eng_min=0, eng_max=1000)


def settle(tank: Tank) -> None:
    """The tank phase of a plant with one tank and no pump."""
    tank.give(DT)
    tank.settle(DT)


def settling_tank(turbidity_ntu: float) -> SettlingTank:
    return SettlingTank(
        "T2",
        capacity_l=10,
        level_l=5,
        mixed_ntu=400,
        clear_ntu=0,
        settle_tau_s=2,
        mix_tau_s=1,
        turbidity_ntu=turbidity_ntu,
    )


def test_motor_feedback_follows_running_after_the_delay() -> None:
    motor = Motor("M1", "MOTOR", "RUN_FB", feedback_delay_s=0.2)
    feedback: list[bool | int] = []
    for _ in range(6):
        motor.step(DT, {"MOTOR": True})
        feedback.append(motor.drives()["RUN_FB"])
    assert feedback == [False, False, False, True, True, True]
    motor.step(DT, {"MOTOR": False})
    assert motor.drives() == {"RUN_FB": False}
    assert motor.states() == {"running": False}


def test_a_jammed_motor_ignores_its_command() -> None:
    motor = Motor("M1", "MOTOR", "RUN_FB", feedback_delay_s=0.1)
    motor.jammed = True
    for _ in range(10):
        motor.step(DT, {"MOTOR": True})
    assert motor.states() == {"running": False}
    assert motor.drives() == {"RUN_FB": False}


def test_a_motor_jammed_while_running_keeps_running() -> None:
    motor = Motor("M1", "MOTOR", None, feedback_delay_s=0.1)
    motor.step(DT, {"MOTOR": True})
    motor.jammed = True
    motor.step(DT, {"MOTOR": False})
    assert motor.running
    assert motor.drives() == {}


def test_valve_travel_and_flow() -> None:
    tank = Tank("T1", capacity_l=100, level_l=0)
    valve = Valve("V1", "INLET", tank, None, flow_lps=10, travel_s=0.2)
    positions: list[float] = []
    for _ in range(5):
        valve.step(DT, {"INLET": True})
        settle(tank)
        positions.append(valve.position)
    assert positions == pytest.approx([0.25, 0.5, 0.75, 1.0, 1.0])
    # Litres added: 10 L/s * 0.05 s * (0.25 + 0.5 + 0.75 + 1 + 1).
    assert tank.level_l == pytest.approx(0.5 * 3.5)
    valve.step(DT, {"INLET": False})
    assert valve.position == pytest.approx(0.75)


def test_an_instant_valve_opens_in_one_step() -> None:
    tank = Tank("T1", capacity_l=100, level_l=0)
    valve = Valve("V1", "INLET", tank, None, flow_lps=10, travel_s=0)
    valve.step(DT, {"INLET": True})
    assert valve.position == 1.0
    assert valve.states()["flow_lps"] == 10


def test_pump_draws_only_what_the_tank_holds() -> None:
    tank = Tank("T1", capacity_l=100, level_l=0.3)
    pump = Pump("P1", "DRAIN", None, 0.2, tank=tank, flow_lps=8)
    pump.step(DT, {"DRAIN": True})
    tank.give(DT)
    pump.deliver(DT)
    tank.settle(DT)
    assert tank.level_l == 0.0
    assert pump.states()["flow_lps"] == pytest.approx(0.3 / DT)
    pump.step(DT, {"DRAIN": True})
    tank.give(DT)
    pump.deliver(DT)
    tank.settle(DT)
    assert pump.states() == {"running": True, "flow_lps": 0.0}


def test_tank_overflow_and_clamping() -> None:
    tank = Tank("T1", capacity_l=10, level_l=9.9)
    tank.add_inflow(0.5)
    settle(tank)
    assert tank.level_l == 10
    assert tank.overflow
    assert tank.level_pct == 100
    settle(tank)  # no inflow: full but not overflowing
    assert not tank.overflow


def test_two_pumps_share_a_nearly_empty_tank() -> None:
    tank = Tank("T1", capacity_l=100, level_l=1.0)
    tank.request_outflow("P1", 1.0)
    tank.request_outflow("P2", 1.0)
    settle(tank)
    assert tank.delivered == {"P1": pytest.approx(0.5), "P2": pytest.approx(0.5)}
    assert tank.level_l == 0


@pytest.mark.parametrize(
    ("true_when", "level", "active"),
    [("above", 85, True), ("above", 84.9, False), ("below", 10, True), ("below", 10.1, False)],
)
def test_level_switch(true_when: str, level: float, active: bool) -> None:
    tank = Tank("T1", capacity_l=100, level_l=level)
    switch = LevelSwitch(
        "LS", "LS_X", tank, at_pct=85 if true_when == "above" else 10, true_when=true_when
    )
    switch.sense()
    assert switch.drives() == {"LS_X": active}


def test_level_sensor_scales_to_the_register() -> None:
    tank = Tank("T1", capacity_l=200, level_l=50)
    scale = Scale(raw_min=0, raw_max=10000, eng_min=0, eng_max=100)
    sensor = LevelSensor("LT", "LEVEL", tank, scale, noise_pct=0, rng=random.Random(0))
    sensor.sense()
    assert sensor.drives() == {"LEVEL": 2500}
    assert sensor.states() == {"reading_pct": 25.0}


def test_sensor_noise_is_bounded_and_seeded() -> None:
    def readings(seed: int) -> list[float]:
        tank = Tank("T1", capacity_l=100, level_l=50)
        scale = Scale(raw_min=0, raw_max=10000, eng_min=0, eng_max=100)
        sensor = LevelSensor("LT", "LEVEL", tank, scale, noise_pct=0.5, rng=random.Random(seed))
        values: list[float] = []
        for _ in range(50):
            sensor.sense()
            values.append(sensor.reading_pct)
        return values

    assert readings(7) == readings(7)
    assert readings(7) != readings(8)
    assert all(49.5 <= value <= 50.5 for value in readings(7))


def test_scale_clamps_and_rounds() -> None:
    scale = Scale(raw_min=400, raw_max=2000, eng_min=0, eng_max=100)
    assert scale.to_raw(-5) == 400
    assert scale.to_raw(50) == 1200
    assert scale.to_raw(150) == 2000


def test_component_set_steps_drives_then_tanks_then_sensors() -> None:
    document = yaml.safe_load(
        (Path(__file__).parents[3] / "schemas/examples/plant/valid-tank.yaml").read_text()
    )
    plant = load_plant_document(document)
    io = {point.tag: point for point in plant.spec.io}
    components = ComponentSet.build(plant.spec.components, io, random.Random(0))
    components.sense()
    assert components.drives()["LS_HIGH"] is False
    components.step(DT, {"INLET": True, "DRAIN": False})
    states = components.states()
    # The valve opened a tenth of the way (0.05 s of a 0.5 s travel) and the tank saw it.
    assert states["V1.position"] == pytest.approx(0.1)
    assert states["T1.level_l"] == pytest.approx(10 + 5 * 0.1 * DT)
    assert set(states) >= {
        "T1.level_pct",
        "T1.overflow",
        "P1.running",
        "LSH.active",
        "LT1.reading_pct",
    }


# --- added in B7: transfers, draining, passive flows, settling, hysteresis --------------------


def settling_example(*, reverse_tanks: bool = False) -> ComponentSet:
    text = (Path(__file__).parents[3] / "schemas/examples/plant/valid-settling.yaml").read_text()
    document = yaml.safe_load(text)
    document["components"][0]["params"]["inflow_lps"] = 0
    if reverse_tanks:
        document["components"].reverse()
    plant = load_plant_document(document)
    io = {point.tag: point for point in plant.spec.io}
    return ComponentSet.build(plant.spec.components, io, random.Random(0))


@pytest.mark.parametrize("reverse_tanks", [False, True])
def test_a_transfer_conserves_litres_whatever_the_order(reverse_tanks: bool) -> None:
    components = settling_example(reverse_tanks=reverse_tanks)
    for step in range(1, 141):
        components.step(DT, {"FEED": True})
        states = components.states()
        assert states["T1.level_l"] == pytest.approx(8 - DT * step)
        assert states["T2.level_l"] == pytest.approx(2 + DT * step)
        assert states["P1.flow_lps"] == pytest.approx(1)


def test_a_transfer_from_an_empty_tank_delivers_what_was_left() -> None:
    source, target = Tank("T1", 10, 0.03), Tank("T2", 10, 0)
    pump = Pump("P1", "FEED", None, 0.2, tank=source, into=target, flow_lps=1)
    components = ComponentSet({"P1": pump, "T2": target, "T1": source})
    for _ in range(3):
        components.step(DT, {"FEED": True})
    assert (source.level_l, target.level_l) == (0, pytest.approx(0.03))
    assert pump.states() == {"running": True, "flow_lps": 0}


def test_a_drain_valve_reports_the_flow_it_delivered() -> None:
    tank = Tank("T2", capacity_l=10, level_l=0.02)
    valve = Valve("V1", "SLUDGE", None, tank, flow_lps=1, travel_s=0)
    components = ComponentSet({"T2": tank, "V1": valve})
    components.step(DT, {"SLUDGE": True})
    assert tank.level_l == 0
    assert valve.states() == {"position": 1.0, "flow_lps": pytest.approx(0.02 / DT)}


def test_a_passive_supply_stops_at_the_brim_without_overflowing() -> None:
    tank = Tank("T1", capacity_l=1, level_l=0.9, inflow_lps=1)
    for _ in range(5):
        settle(tank)
        assert not tank.overflow
    assert tank.level_l == pytest.approx(1)


def test_a_passive_draw_off_empties_the_tank() -> None:
    tank = Tank("T3", capacity_l=1, level_l=0.12, outflow_lps=1)
    levels: list[float] = []
    for _ in range(4):
        settle(tank)
        levels.append(tank.level_l)
    assert levels == pytest.approx([0.07, 0.02, 0, 0])


def test_still_water_clears_and_air_or_inflow_stirs_it_up() -> None:
    tank = settling_tank(turbidity_ntu=400)
    air = AirPump("AP1", "AIR", None, 0.2, tank=tank)
    for _ in range(40):  # one settling time constant
        air.step(DT, {"AIR": False})
        settle(tank)
    assert tank.turbidity_ntu == pytest.approx(400 / math.e)
    before = tank.turbidity_ntu
    air.step(DT, {"AIR": True})
    settle(tank)
    assert tank.turbidity_ntu > before
    before = tank.turbidity_ntu
    air.step(DT, {"AIR": False})
    tank.add_inflow(0.05)
    settle(tank)
    assert tank.turbidity_ntu > before
    before = tank.turbidity_ntu
    tank.request_outflow("P2", 0.05)  # decanting does not stir
    settle(tank)
    assert tank.turbidity_ntu < before


def test_turbidity_sensor_scales_and_bounds_its_noise() -> None:
    tank = settling_tank(turbidity_ntu=250)
    sensor = TurbiditySensor("TU1", "TURBIDITY", tank, NTU, noise_ntu=2, rng=random.Random(1))
    readings: list[int] = []
    for _ in range(50):
        sensor.sense()
        readings.append(int(sensor.drives()["TURBIDITY"]))
    assert min(readings) >= 248
    assert max(readings) <= 252
    assert len(set(readings)) > 1
    tank.turbidity_ntu = 0
    for _ in range(20):
        sensor.sense()
        assert sensor.reading_ntu >= 0


@pytest.mark.parametrize(
    ("true_when", "levels", "expected"),
    [
        ("above", [69, 70, 66, 65, 64.9, 66], [False, True, True, True, False, False]),
        ("below", [71, 70, 74, 75, 75.1, 74], [False, True, True, True, False, False]),
    ],
)
def test_a_float_holds_through_its_hysteresis(
    true_when: str, levels: list[float], expected: list[bool]
) -> None:
    tank = Tank("T2", capacity_l=100, level_l=0)
    switch = LevelSwitch("LS", "X", tank, 70, true_when, hysteresis_pct=5)
    seen: list[bool] = []
    for level in levels:
        tank.level_l = level
        switch.sense()
        seen.append(switch.active)
    assert seen == expected
