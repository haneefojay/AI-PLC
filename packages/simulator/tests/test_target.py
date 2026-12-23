"""Target profiles (docs/specs/deploy-protocol.md section 1) and the board's Modbus device."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from aiplc_plc.packaging import ModbusRtuDevice, ModbusTcpDevice, modbus_master_config
from aiplc_simulator.link import board_device
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.target import (
    TargetProfileError,
    estop_problems,
    io_problems,
    load_target_profile,
    parse_board_link,
    read_target_profile,
)

ROOT = Path(__file__).parents[3]
EXAMPLES = ROOT / "schemas/examples/target-profile"
RIG = PlantRegistry().get("wastewater-rig")
RIG_PROFILE = read_target_profile(ROOT / "plants/wastewater-rig/profile.yaml")


def wired() -> dict[str, Any]:
    return json.loads((EXAMPLES / "valid-wired.json").read_text(encoding="utf-8"))


def problems(document: Any) -> str:
    with pytest.raises(TargetProfileError) as caught:
        load_target_profile(document)
    return "; ".join(caught.value.problems)


def test_a_wired_profile_has_no_blanks_and_survives_the_round_trip() -> None:
    document = wired()
    profile = load_target_profile(document)
    assert profile.blank_values() == []
    assert profile.document == document
    assert load_target_profile(profile.document).sha256 == profile.sha256


def test_blanks_are_named_one_by_one() -> None:
    blank = json.loads((EXAMPLES / "valid-blank.json").read_text(encoding="utf-8"))
    assert load_target_profile(blank).blank_values() == [
        "START_PB.pin",
        "START_PB.true_level",
        "START_PB.pull_up",
        "ESTOP.pin",
        "ESTOP.true_level",
        "ESTOP.pull_up",
        "TURBIDITY.pin",
        "TURBIDITY.scale",
        "MOTOR.pin",
        "MOTOR.on_level",
    ]


def test_a_missing_polarity_is_an_error_not_a_default() -> None:
    document = wired()
    del document["points"][3]["on_level"]
    assert "points/3: 'on_level' is a required property" in problems(document)


def test_two_tags_cannot_share_a_pin_even_under_its_two_names() -> None:
    document = wired()
    document["points"][0]["pin"] = 54
    assert "START_PB, TURBIDITY use the same pin, 54" in problems(document)


def test_the_scale_goes_up() -> None:
    document = wired()
    document["points"][2]["scale"]["adc_min"] = 900
    assert "adc_min must be below adc_max" in problems(document)


@pytest.mark.parametrize("pin", [0, 1, 70, "A16", "D5"])
def test_pins_the_board_does_not_offer(pin: int | str) -> None:
    document = wired()
    document["points"][3]["pin"] = pin
    assert "points/3/pin" in problems(document)


def test_the_profile_has_to_match_the_plant() -> None:
    assert io_problems(RIG_PROFILE, RIG) == []
    document = copy.deepcopy(RIG_PROFILE.document)
    del document["points"][0]
    document["points"][0]["address"] = 40
    document["points"][-1]["class"] = "actuator"
    document["points"][1]["tag"] = "PANIC"
    assert io_problems(load_target_profile(document), RIG) == [
        "START_PB is missing from the profile.",
        "ESTOP is missing from the profile.",
        "PANIC is not in the plant's I/O map.",
        "STOP_PB has another type, direction, address or class than in the plant's I/O map.",
        "BUZZER has another type, direction, address or class than in the plant's I/O map.",
    ]
    other = load_target_profile({**document, "plant": "wastewater-sbr"})
    assert io_problems(other, RIG) == [
        "The profile is for the plant 'wastewater-sbr', not 'wastewater-rig'."
    ]


def test_only_a_normally_closed_emergency_stop_may_reach_hardware() -> None:
    plants = PlantRegistry()
    assert estop_problems(RIG) == []
    assert estop_problems(plants.get("motor-start-stop")) == [
        "ESTOP is not normally closed, so a broken wire would look like a released E-stop."
    ]


def test_the_board_link() -> None:
    assert parse_board_link("rtu:/dev/ttyRIG") == "/dev/ttyRIG"
    assert parse_board_link("tcp:io-board:5020") == ("io-board", 5020)
    for wrong in ("/dev/ttyRIG", "rtu:/etc/passwd", "rtu:/dev/../etc/passwd", "tcp:x:0", "tcp:x"):
        with pytest.raises(ValueError, match="not a board link"):
            parse_board_link(wrong)


def test_the_device_on_the_serial_port() -> None:
    device = board_device(RIG, RIG_PROFILE, "rtu:/dev/ttyRIG")
    assert isinstance(device, ModbusRtuDevice)
    [entry] = modbus_master_config([device])
    config: Any = entry["config"]
    points = config.pop("io_points")
    assert config == {
        "type": "SLAVE",
        "transport": "rtu",
        "serial_port": "/dev/ttyRIG",
        "baud_rate": 115200,
        "parity": "N",
        "stop_bits": 1,
        "data_bits": 8,
        "timeout_ms": 500,
        "slave_id": 1,
    }
    # One command writes every output: the board's watchdog counts only such commands.
    assert [(p["fc"], p["offset"], p["len"]) for p in points] == [
        (2, "0x0000", 9),
        (15, "0x0000", 7),
        (4, "0x0000", 1),
    ]


def test_the_device_over_tcp() -> None:
    device = board_device(RIG, RIG_PROFILE, "tcp:io-board:5020")
    assert isinstance(device, ModbusTcpDevice)
    assert (device.host, device.port, device.slave_id) == ("io-board", 5020, 1)
