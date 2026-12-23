"""The I/O board's rules (deploy-protocol.md section 7), checked on the firmware's own code."""

from __future__ import annotations

import copy
import os
import random
import shutil
import struct
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, cast

import pytest

from aiplc_simulator import board as board_module
from aiplc_simulator.board import (
    FIRST_VIRTUAL_PIN,
    REPOSITORY,
    BoardCore,
    BoardError,
    pin_map_header,
    wires,
)
from aiplc_simulator.cli import main
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.target import TargetProfile, load_target_profile, read_target_profile

RIG = PlantRegistry(REPOSITORY / "plants").get("wastewater-rig")
BLANK = read_target_profile(REPOSITORY / "plants" / "wastewater-rig" / "profile.yaml")
ESTOP = 2
ALL_INPUTS = b"\x02\x00\x00\x00\x09"
READ_TURBIDITY = b"\x04\x00\x00\x00\x01"


def wired(**points: dict[str, Any]) -> TargetProfile:
    """The rig's profile with values that only this test has. Nobody wired a rig like this."""
    document = copy.deepcopy(BLANK.document)
    for index, point in enumerate(document["points"]):
        if point["type"] == "INT":
            point["pin"] = "A0"
            point["scale"] = {"adc_min": 100, "adc_max": 900, "value_min": 0, "value_max": 800}
        elif point["direction"] == "input":
            point |= {"pin": 22 + index, "true_level": "low", "pull_up": True}
        else:
            point |= {"pin": 22 + index, "on_level": "low" if index % 2 else "high"}
        point |= points.get(point["tag"], {})
    return load_target_profile(document)


@dataclass
class Bench:
    """A board on a bench: its pins, and a clock that the test turns."""

    profile: TargetProfile = field(default_factory=wired)
    now: int = 0
    log: list[tuple[str, int, bool]] = field(default_factory=list[tuple[str, int, bool]])
    level: dict[int, int] = field(default_factory=dict[int, int])

    def __post_init__(self) -> None:
        self.wires = {w.point.tag: w for w in wires(self.profile, RIG, no_pins=False)}
        self.core = BoardCore(
            list(self.wires.values()),
            slave_id=1,
            watchdog_ms=500,
            no_pins=False,
            write=lambda pin, high: self.log.append(("write", pin, high)),
            read=lambda pin, _: self.level.get(pin, 0),
            make=lambda pin, output, pull_up: self.log.append(
                ("output" if output else "input", pin, pull_up)
            ),
        )
        self.set(STOP_PB=True, ESTOP=True)  # normally closed: TRUE is not pressed
        self.set(**{t: False for t in ("START_PB", "MODE_SEL", "T1_LOW", "T2_HIGH")})
        assert self.core.begin(self.now)

    def set(self, **values: bool) -> None:
        for tag, value in values.items():
            wire = self.wires[tag]
            self.level[wire.pin] = int(value == wire.high)

    def is_on(self, tag: str) -> bool:
        wire = self.wires[tag]
        levels = [high for what, pin, high in self.log if what == "write" and pin == wire.pin]
        return levels[-1] == wire.high

    def on(self) -> set[str]:
        return {t for t, w in self.wires.items() if w.point.direction == "output" and self.is_on(t)}

    def ask(self, request: bytes) -> bytes:
        return self.core.handle(request, self.now)

    def write(self, bits: int) -> bytes:
        return self.ask(b"\x0f\x00\x00\x00\x07\x01" + bytes([bits]))

    def inputs(self) -> int:
        answer = self.ask(ALL_INPUTS)
        assert answer[:2] == b"\x02\x02"
        return int(struct.unpack("<H", answer[2:])[0])

    def cycle(self, bits: int = 0, *, ms: int = 520, step: int = 20) -> None:
        """What the runtime does: write every output, read every input, again and again."""
        for _ in range(ms // step):
            self.now += step
            self.write(bits)
            self.inputs()

    def release(self) -> None:
        self.cycle(0, ms=560)
        assert self.core.released


P1, P2, AIR, VALVE, LAMP_RUN, LAMP_FAULT, BUZZER = (1 << n for n in range(7))


def test_every_output_is_off_before_its_pin_becomes_an_output() -> None:
    bench = Bench()
    for wire in bench.wires.values():
        own = [(what, value) for what, pin, value in bench.log if pin == wire.pin]
        if wire.point.direction == "output":
            assert own[0] == ("write", not wire.high)
            assert own[1][0] == "output"
            assert all(what != "write" or level is not wire.high for what, level in own)
        else:
            assert own == [("input", wire.pull_up)]
    assert bench.on() == set()
    assert not bench.core.released


def test_it_is_released_after_the_zeros_and_then_all_off() -> None:
    bench = Bench()
    bench.cycle(0, ms=500)
    assert not bench.core.released and bench.inputs() == 0
    bench.cycle(0, ms=60)
    assert bench.core.released
    assert bench.inputs() >> ESTOP & 1
    bench.write(P1 | LAMP_RUN)
    assert bench.on() == {"P1_FEED", "LAMP_RUN"}
    assert bench.ask(b"\x01\x00\x00\x00\x07") == bytes([1, 1, P1 | LAMP_RUN])


def test_silence_switches_everything_off_and_the_old_command_does_not_come_back() -> None:
    bench = Bench()
    bench.release()
    bench.cycle(P1 | LAMP_RUN, ms=100)
    bench.now += 500
    bench.core.poll(bench.now)
    assert bench.on() == {"P1_FEED", "LAMP_RUN"}
    bench.now += 1
    bench.core.poll(bench.now)
    assert bench.on() == set(), "lamps too"
    # The link returns, and the runtime repeats what it last commanded.
    assert bench.write(P1 | LAMP_RUN) == b"\x0f\x00\x00\x00\x07", "answered, not carried out"
    assert bench.on() == set()
    bench.cycle(P1, ms=2000)
    assert not bench.core.released, "as long as an actuator is commanded on"
    bench.cycle(LAMP_FAULT, ms=40)
    assert bench.core.released
    assert bench.on() == {"LAMP_FAULT"}, "a lamp does not keep it in the safe state"


def test_a_late_command_does_not_hide_the_silence() -> None:
    bench = Bench()
    bench.release()
    bench.cycle(P1, ms=100)
    bench.now += 501  # nobody called poll meanwhile
    bench.write(P1)
    assert bench.on() == set() and not bench.core.released


def test_all_off_between_two_steps_is_no_reset() -> None:
    """While the tank settles, the program commands every pump off without being reset."""
    bench = Bench()
    bench.release()
    bench.now += 600
    bench.core.poll(bench.now)
    for _ in range(100):
        bench.now += 20
        bench.write(0)
    assert not bench.core.released, "the program has not read its inputs"


def test_the_zeros_must_be_read_without_a_pause() -> None:
    bench = Bench()
    bench.cycle(P1, ms=400)
    bench.now += 251
    bench.cycle(P1, ms=400)
    bench.write(0)
    assert not bench.core.released, "400 ms twice are not 500 ms"
    bench.cycle(P1, ms=200)
    bench.now += 251
    bench.write(0)
    assert not bench.core.released, "the zeros are old"
    for _ in range(40):  # reads that leave the E-stop out
        bench.now += 20
        bench.ask(b"\x02\x00\x00\x00\x02")
        bench.write(0)
    assert not bench.core.released


def test_only_a_command_for_every_output_counts() -> None:
    bench = Bench()
    bench.release()
    for _ in range(30):
        bench.now += 20
        bench.ask(b"\x05\x00\x04\xff\x00")  # one lamp
        bench.ask(b"\x0f\x00\x00\x00\x08\x01\x00")  # refused: one coil too many
        bench.inputs()
        bench.core.poll(bench.now)
    assert not bench.core.released


def test_a_reset_is_a_new_start() -> None:
    bench = Bench()
    bench.release()
    bench.write(P1)
    bench.log.clear()
    assert bench.core.begin(bench.now)
    assert bench.on() == set()
    assert not bench.core.released and bench.inputs() == 0


def test_the_clock_may_wrap_around() -> None:
    bench = Bench(now=2**32 - 300)
    bench.release()
    bench.cycle(P1, ms=1000)
    assert bench.on() == {"P1_FEED"}
    bench.now += 501
    bench.core.poll(bench.now)
    assert bench.on() == set()


@pytest.mark.parametrize("level", ["low", "high"])
def test_polarity_is_a_setting_of_each_pin(level: str) -> None:
    profile = wired(P1_FEED={"on_level": level}, ESTOP={"true_level": level})
    bench = Bench(profile)
    pin = bench.wires["P1_FEED"].pin
    assert ("write", pin, level == "low") in bench.log, "off is the other level"
    bench.release()
    bench.write(P1)
    assert bench.log[-7:][0] == ("write", pin, level == "high")
    bench.level[bench.wires["ESTOP"].pin] = int(level == "high")
    assert bench.inputs() >> ESTOP & 1
    bench.level[bench.wires["ESTOP"].pin] = int(level != "high")
    assert not bench.inputs() >> ESTOP & 1


def test_a_register_follows_its_scale() -> None:
    bench = Bench()
    pin = bench.wires["TURBIDITY"].pin
    bench.level[pin] = 500
    assert bench.ask(READ_TURBIDITY) == b"\x04\x02\x00\x00", "zero in the safe state"
    bench.release()
    for reading, value in [(100, 0), (500, 400), (900, 800), (1023, 923), (0, 0)]:
        bench.level[pin] = reading
        assert bench.ask(READ_TURBIDITY) == b"\x04\x02" + struct.pack(">H", value)


@pytest.mark.parametrize(
    ("request_", "answer"),
    [
        (b"\x03\x00\x00\x00\x01", b"\x83\x01"),
        (b"\x10\x00\x00\x00\x01\x02\x00\x00", b"\x90\x01"),
        (b"\x02\x00\x00\x00\x0a", b"\x82\x02"),
        (b"\x02\xff\xff\x00\x02", b"\x82\x02"),
        (b"\x02\x00\x00\x00\x00", b"\x82\x03"),
        (b"\x02\x00\x00\x07\xd1", b"\x82\x03"),
        (b"\x02\x00\x00", b"\x82\x03"),
        (b"\x04\x00\x01\x00\x01", b"\x84\x02"),
        (b"\x05\x00\x00\x12\x34", b"\x85\x03"),
        (b"\x05\x00\x07\xff\x00", b"\x85\x02"),
        (b"\x0f\x00\x00\x00\x07\x02\x00\x00", b"\x8f\x03"),
        (b"\x0f\x00\x00\x00\x07\x01", b"\x8f\x03"),
    ],
)
def test_a_wrong_request_is_refused(request_: bytes, answer: bytes) -> None:
    assert Bench().ask(request_) == answer


# --- the serial line ------------------------------------------------------------------------


def crc(data: bytes) -> bytes:
    value = 0xFFFF
    for byte in data:
        value ^= byte
        for _ in range(8):
            value = (value >> 1) ^ 0xA001 if value & 1 else value >> 1
    return struct.pack("<H", value)


def frame(pdu: bytes, slave: int = 1) -> bytes:
    data = bytes([slave]) + pdu
    return data + crc(data)


def test_frames_over_the_serial_line() -> None:
    bench = Bench()
    assert crc(b"\x01\x04\x02\xff\xff") == b"\xb8\x80", "the checksum example of the standard"
    asked = frame(ALL_INPUTS)
    assert bench.core.receive(asked, 100) == frame(b"\x02\x02\x00\x00")
    assert bench.core.receive(asked[:3], 200) == b""
    assert bench.core.receive(asked[3:], 215) == frame(b"\x02\x02\x00\x00"), "USB makes pauses"
    write = frame(b"\x0f\x00\x00\x00\x07\x01\x00")
    assert bench.core.receive(write + asked, 300) == (
        frame(b"\x0f\x00\x00\x00\x07") + frame(b"\x02\x02\x00\x00")
    )


def test_broken_and_foreign_frames_get_no_answer() -> None:
    bench = Bench()
    asked = frame(ALL_INPUTS)
    broken = asked[:-1] + bytes([asked[-1] ^ 1])
    assert bench.core.receive(broken, 100) == b""
    assert bench.core.receive(asked, 110) == b"", "until the line was quiet"
    assert bench.core.receive(asked, 131) != b""
    assert bench.core.receive(frame(ALL_INPUTS, slave=2), 200) == b""
    assert bench.core.receive(asked, 201) != b""
    assert bench.core.receive(asked[:5], 300) == b""  # cut off
    assert bench.core.receive(asked, 400) != b""
    other = frame(b"\x2b\x0e\x01\x00")
    assert bench.core.receive(other, 500) == b""
    assert bench.core.poll(510) == b""
    assert bench.core.poll(521) == frame(b"\xab\x01"), "only a pause ends an unknown request"


def test_noise_never_switches_anything_on() -> None:
    bench = Bench()
    generator = random.Random(7)
    for now in range(0, 60_000, 7):
        size = generator.randrange(1, 40)
        data = bytes(generator.choice([1, 2, 5, 15, 0, 255, 7]) for _ in range(size))
        bench.core.receive(data, now)
        bench.core.poll(now)
    assert bench.on() == set() and not bench.core.released


# --- the pin map ----------------------------------------------------------------------------


def test_the_rigs_own_profile_is_blank_and_makes_no_firmware(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(BoardError, match=r"nobody guesses one: START_PB\.pin"):
        pin_map_header(BLANK, RIG)
    out = tmp_path / "pin_map.h"

    def toolchain() -> Any:
        raise AssertionError("no toolchain is needed")

    asked = ["board-map", "--plant", "wastewater-rig", "--out", str(out)]
    assert main(asked, toolchain=toolchain) == 2
    assert not out.exists() and "blank values" in capsys.readouterr().err
    assert main([*asked, "--no-pins"], toolchain=toolchain) == 0
    assert "#define BOARD_NO_PINS 1" in out.read_text()


def test_a_header_says_every_fact_of_the_profile() -> None:
    header = pin_map_header(wired(), RIG)
    assert "{2, 24, board::LEVEL_LOW, board::PULL_UP_ON, true, true},  // ESTOP" in header
    assert "{0, 54, 100, 900, 0, 800},  // TURBIDITY" in header
    assert "{0, 32, board::LEVEL_HIGH, true},  // P1_FEED" in header
    assert "#define BOARD_NO_PINS 0" in header


@pytest.mark.parametrize(
    ("tag", "field_", "value"),
    [("ESTOP", 1, 0), ("ESTOP", 2, 0), ("ESTOP", 3, 0), ("P1_FEED", 1, 1), ("P1_FEED", 2, 0)],
)
def test_the_firmware_checks_the_map_again(tag: str, field_: int, value: int) -> None:
    """A map with a blank, however it got there: no pin is touched and nothing is answered."""
    private = cast("Any", board_module)
    library = private._load()
    touched: list[int] = []

    def write(pin: int, _high: bool) -> None:
        touched.append(pin)

    def make(pin: int, _output: bool, _pull_up: bool) -> None:
        touched.append(pin)

    def read(_pin: int, _analog: bool) -> int:
        return 0

    callbacks = (private._WRITE(write), private._MAKE(make), private._READ(read))

    def begin(estop: list[int], pump: list[int]) -> bool:
        host = library.board_new(1, 500, False, *callbacks)
        library.board_add_input(host, *estop, True, True)
        library.board_add_output(host, *pump, True)
        started = bool(library.board_begin(host, 0))
        if not started:
            answer = bytes(8)
            assert library.board_handle(host, ALL_INPUTS, 5, answer, 0) == 0
        library.board_free(host)
        return started

    good = {"ESTOP": [2, 24, 1, 2], "P1_FEED": [0, 32, 1]}
    assert begin(*good.values())
    touched.clear()
    good[tag][field_] = value
    assert not begin(*good.values())
    assert touched == []


def test_blank_values_get_no_real_pin_in_the_simulated_board() -> None:
    assert min(wire.pin for wire in wires(BLANK, RIG, no_pins=True)) == FIRST_VIRTUAL_PIN


@pytest.mark.skipif(
    shutil.which("avr-g++") is None and "CI" not in os.environ,
    reason="needs gcc-avr, avr-libc and arduino-core-avr",
)
@pytest.mark.parametrize("no_pins", [False, True])
def test_it_compiles_for_the_mega(tmp_path: Path, no_pins: bool) -> None:
    header = tmp_path / "test_pins.h"
    profile = BLANK if no_pins else wired()
    header.write_text(pin_map_header(profile, RIG, no_pins=no_pins), encoding="utf-8")
    script = REPOSITORY / "scripts" / "firmware-build.sh"
    done = subprocess.run(  # noqa: S603 - our own script
        [str(script), str(tmp_path / "out"), str(header)], capture_output=True, text=True
    )
    assert done.returncode == 0, done.stderr
    assert (tmp_path / "out" / "mega-io.hex").stat().st_size > 1000


def test_it_does_not_build_without_a_pin_map(tmp_path: Path) -> None:
    script = REPOSITORY / "scripts" / "firmware-build.sh"
    done = subprocess.run(  # noqa: S603 - our own script
        [str(script), str(tmp_path / "out"), str(tmp_path / "none.h")],
        capture_output=True,
        text=True,
    )
    assert done.returncode == 1 and "There is no pin map" in done.stderr
