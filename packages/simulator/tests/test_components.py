"""Component library v1: each component's behaviour per step (plant-format.md §3)."""

from __future__ import annotations

import random
from pathlib import Path

import pytest
import yaml

from aiplc_simulator.components import (
    ComponentSet,
    LevelSensor,
    LevelSwitch,
    Motor,
    Pump,
    Tank,
    Valve,
)
from aiplc_simulator.loader import load_plant_document
from aiplc_simulator.model import Scale

DT = 0.05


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
    valve = Valve("V1", "INLET", tank, flow_lps=10, travel_s=0.2)
    positions: list[float] = []
    for _ in range(5):
        valve.step(DT, {"INLET": True})
        tank.step(DT)
        positions.append(valve.position)
    assert positions == pytest.approx([0.25, 0.5, 0.75, 1.0, 1.0])
    # Litres added: 10 L/s * 0.05 s * (0.25 + 0.5 + 0.75 + 1 + 1).
    assert tank.level_l == pytest.approx(0.5 * 3.5)
    valve.step(DT, {"INLET": False})
    assert valve.position == pytest.approx(0.75)


def test_an_instant_valve_opens_in_one_step() -> None:
    tank = Tank("T1", capacity_l=100, level_l=0)
    valve = Valve("V1", "INLET", tank, flow_lps=10, travel_s=0)
    valve.step(DT, {"INLET": True})
    assert valve.position == 1.0
    assert valve.states()["flow_lps"] == 10


def test_pump_draws_only_what_the_tank_holds() -> None:
    tank = Tank("T1", capacity_l=100, level_l=0.3)
    pump = Pump("P1", "DRAIN", None, 0.2, tank=tank, flow_lps=8)
    pump.step(DT, {"DRAIN": True})
    tank.step(DT)
    pump.after_tanks(DT)
    assert tank.level_l == 0.0
    assert pump.states()["flow_lps"] == pytest.approx(0.3 / DT)
    pump.step(DT, {"DRAIN": True})
    tank.step(DT)
    pump.after_tanks(DT)
    assert pump.states() == {"running": True, "flow_lps": 0.0}


def test_tank_overflow_and_clamping() -> None:
    tank = Tank("T1", capacity_l=10, level_l=9.9)
    tank.add_inflow(0.5)
    tank.step(DT)
    assert tank.level_l == 10
    assert tank.overflow
    assert tank.level_pct == 100
    tank.step(DT)  # no inflow: full but not overflowing
    assert not tank.overflow


def test_two_pumps_share_a_nearly_empty_tank() -> None:
    tank = Tank("T1", capacity_l=100, level_l=1.0)
    tank.request_outflow("P1", 1.0)
    tank.request_outflow("P2", 1.0)
    tank.step(DT)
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
    components.sense_initial()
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
