"""The I/O board's firmware on the PC side: its pin map, and its logic as a library.

``firmware/mega-io/src/board_core.cpp`` holds the rules of the board (``deploy-protocol.md``
section 7). The Mega runs that file, and :class:`BoardCore` loads the same file, compiled for this
machine, so the simulated board and the real one cannot drift apart.
"""

from __future__ import annotations

import ctypes
import hashlib
import os
import shutil
import subprocess
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from aiplc_simulator.errors import SimulatorError
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import IoPoint
from aiplc_simulator.target import AdcScale, TargetPoint, TargetProfile, io_problems

REPOSITORY = Path(__file__).parents[4]
FIRMWARE_DIR = REPOSITORY / "firmware" / "mega-io"
PIN_MAP_PATH = FIRMWARE_DIR / "src" / "pin_map.h"
BUILD_DIR = REPOSITORY / "var" / "board"
SOURCES = ("src/board_core.h", "src/board_core.cpp", "host/host_board.cpp")

#: Numbers for points without a pin. The Mega has no such pin.
FIRST_VIRTUAL_PIN = 100
#: The reading is the value: for a register whose scale nobody knows yet.
IDENTITY = AdcScale(adc_min=0, adc_max=1, value_min=0, value_max=1)


class BoardError(SimulatorError):
    """The pin map or the simulated board cannot be made."""


@dataclass(frozen=True)
class Wire:
    """One point as the board sees it: every value known."""

    point: TargetPoint
    pin: int
    high: bool
    pull_up: bool
    scale: AdcScale
    estop: bool
    normally_closed: bool


def wires(profile: TargetProfile, plant: Plant, *, no_pins: bool) -> list[Wire]:
    """The profile's points with the plant's facts. ``no_pins`` stands in for blank values."""
    problems = io_problems(profile, plant)
    if problems:
        raise BoardError("The profile does not fit the plant: " + " ".join(problems))
    blank = profile.blank_values()
    if blank and not no_pins:
        raise BoardError(
            "The profile has blank values, and nobody guesses one: " + ", ".join(blank) + "."
        )
    outputs_of_type_int = [
        p.tag for p in profile.points if p.direction == "output" and p.type == "INT"
    ]
    if outputs_of_type_int:
        raise BoardError("The board has no outputs of type INT: " + ", ".join(outputs_of_type_int))
    io: dict[str, IoPoint] = {point.tag: point for point in plant.spec.io}
    found: list[Wire] = []
    for index, point in enumerate(profile.points):
        level = point.on_level if point.direction == "output" else point.true_level
        found.append(
            Wire(
                point=point,
                pin=FIRST_VIRTUAL_PIN + index if no_pins else point.pin_number or 0,
                high=level != "low",
                pull_up=bool(point.pull_up),
                scale=point.scale or IDENTITY,
                estop=io[point.tag].role == "estop",
                normally_closed=point.direction == "input" and io[point.tag].active == "low",
            )
        )
    return found


def _kinds(found: list[Wire]) -> tuple[list[Wire], list[Wire], list[Wire]]:
    outputs = [wire for wire in found if wire.point.direction == "output"]
    inputs = [wire for wire in found if wire not in outputs and wire.point.type == "BOOL"]
    registers = [wire for wire in found if wire not in outputs and wire.point.type == "INT"]
    return inputs, registers, outputs


def _flag(value: bool) -> str:
    return "true" if value else "false"


def _level(wire: Wire) -> str:
    return "board::LEVEL_HIGH" if wire.high else "board::LEVEL_LOW"


def _table(kind: str, name: str, rows: list[str]) -> list[str]:
    if not rows:  # C++ has no empty array
        return [f"const board::{kind} *const {name} = nullptr;", ""]
    return [f"const board::{kind} {name}[] = {{", *(f"    {row}" for row in rows), "};", ""]


def pin_map_header(profile: TargetProfile, plant: Plant, *, no_pins: bool = False) -> str:
    """``src/pin_map.h`` of the firmware. Refuses a profile with a blank value."""
    inputs, registers, outputs = _kinds(wires(profile, plant, no_pins=no_pins))
    board = profile.board
    lines = [
        "// Made by `aiplc-sim board-map`. Do not edit it: change the target profile.",
        f"// Profile {profile.sha256}",
        "#pragma once",
        "",
        '#include "board_core.h"',
        "",
        f"#define BOARD_NO_PINS {int(no_pins)}",
        f"#define BOARD_BAUD {board.baud}",
        "",
        "// address, pin, level when TRUE, pull-up, emergency stop, normally closed",
        *_table(
            "InputPoint",
            "BOARD_INPUTS",
            [
                f"{{{w.point.address}, {w.pin}, {_level(w)}, "
                f"board::PULL_UP_{'ON' if w.pull_up else 'OFF'}, {_flag(w.estop)}, "
                f"{_flag(w.normally_closed)}}},  // {w.point.tag}"
                for w in inputs
            ],
        ),
        "// address, pin, converter from and to, value from and to",
        *_table(
            "RegisterPoint",
            "BOARD_REGISTERS",
            [
                f"{{{w.point.address}, {w.pin}, {w.scale.adc_min}, {w.scale.adc_max}, "
                f"{w.scale.value_min}, {w.scale.value_max}}},  // {w.point.tag}"
                for w in registers
            ],
        ),
        "// address, pin, level that switches it on, actuator",
        *_table(
            "OutputPoint",
            "BOARD_OUTPUTS",
            [
                f"{{{w.point.address}, {w.pin}, {_level(w)}, "
                f"{_flag(w.point.output_class == 'actuator')}}},  // {w.point.tag}"
                for w in outputs
            ],
        ),
        "const board::Map BOARD_MAP = {",
        f"    BOARD_INPUTS, {len(inputs)}, BOARD_REGISTERS, {len(registers)},",
        f"    BOARD_OUTPUTS, {len(outputs)}, {board.slave_id}, {board.watchdog_ms},",
        f"    {_flag(no_pins)}}};",
        "",
    ]
    return "\n".join(lines)


# --- the logic as a library -----------------------------------------------------------------

_WRITE = ctypes.CFUNCTYPE(None, ctypes.c_uint8, ctypes.c_bool)
_MAKE = ctypes.CFUNCTYPE(None, ctypes.c_uint8, ctypes.c_bool, ctypes.c_bool)
_READ = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_uint8, ctypes.c_bool)


def build_library(directory: Path = BUILD_DIR) -> Path:
    """Compile the board's logic for this machine, once for each version of its source."""
    digest = hashlib.sha256(b"".join((FIRMWARE_DIR / name).read_bytes() for name in SOURCES))
    library = directory / f"board-{digest.hexdigest()[:16]}.so"
    if library.is_file():
        return library
    compiler = shutil.which("g++") or shutil.which("c++")
    if compiler is None:
        raise BoardError("The simulated board needs a C++ compiler. Install one (apt install g++).")
    directory.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(suffix=".so", dir=directory)
    os.close(handle)
    sources = [str(FIRMWARE_DIR / name) for name in SOURCES if name.endswith(".cpp")]
    flags = ["-std=c++11", "-O2", "-Wall", "-Wextra", "-Werror", "-shared", "-fPIC"]
    command = [compiler, *flags, "-o", temporary, *sources]
    done = subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)  # noqa: S603 - fixed arguments
    if done.returncode != 0:
        Path(temporary).unlink(missing_ok=True)
        raise BoardError("The board's logic does not compile:\n" + done.stderr[-2000:])
    Path(temporary).replace(library)
    return library


def _load() -> ctypes.CDLL:
    library = ctypes.CDLL(str(build_library()))
    u8, u16, u32, i16, i32 = (
        ctypes.c_uint8,
        ctypes.c_uint16,
        ctypes.c_uint32,
        ctypes.c_int16,
        ctypes.c_int32,
    )
    host, flag, data = ctypes.c_void_p, ctypes.c_bool, ctypes.c_char_p
    signatures: dict[str, tuple[object, list[object]]] = {
        "board_new": (host, [u8, u16, flag, _WRITE, _MAKE, _READ]),
        "board_add_input": (None, [host, u8, u8, u8, u8, flag, flag]),
        "board_add_register": (None, [host, u8, u8, i16, i16, i32, i32]),
        "board_add_output": (None, [host, u8, u8, u8, flag]),
        "board_begin": (flag, [host, u32]),
        "board_poll": (u16, [host, u32]),
        "board_receive": (u16, [host, u8, u32]),
        "board_answer": (ctypes.POINTER(u8), [host]),
        "board_handle": (u16, [host, data, u16, data, u32]),
        "board_released": (flag, [host]),
        "board_free": (None, [host]),
    }
    for name, (result, arguments) in signatures.items():
        function = getattr(library, name)
        function.restype, function.argtypes = result, arguments
    return library


class BoardCore:
    """One board. Every time is in milliseconds and may wrap around at 32 bits."""

    def __init__(
        self,
        found: list[Wire],
        *,
        slave_id: int,
        watchdog_ms: int,
        no_pins: bool,
        write: Callable[[int, bool], None],
        read: Callable[[int, bool], int],
        make: Callable[[int, bool, bool], None] = lambda pin, output, pull_up: None,
    ) -> None:
        self._library = _load()
        # The library keeps these addresses, so the objects must live as long as the board.
        self._callbacks = (_WRITE(write), _MAKE(make), _READ(read))
        self._host = self._library.board_new(slave_id, watchdog_ms, no_pins, *self._callbacks)
        inputs, registers, outputs = _kinds(found)
        for wire in inputs:
            self._library.board_add_input(
                self._host,
                wire.point.address,
                wire.pin,
                2 if wire.high else 1,
                2 if wire.pull_up else 1,
                wire.estop,
                wire.normally_closed,
            )
        for wire in registers:
            scale = wire.scale
            self._library.board_add_register(
                self._host,
                wire.point.address,
                wire.pin,
                scale.adc_min,
                scale.adc_max,
                scale.value_min,
                scale.value_max,
            )
        for wire in outputs:
            actuator = wire.point.output_class == "actuator"
            self._library.board_add_output(
                self._host, wire.point.address, wire.pin, 2 if wire.high else 1, actuator
            )

    def begin(self, now: int) -> bool:
        """Power on or reset. False when the map is refused."""
        return bool(self._library.board_begin(self._host, now & 0xFFFFFFFF))

    def _answer(self, size: int) -> bytes:
        return bytes(self._library.board_answer(self._host)[:size]) if size else b""

    def poll(self, now: int) -> bytes:
        return self._answer(self._library.board_poll(self._host, now & 0xFFFFFFFF))

    def receive(self, data: bytes, now: int) -> bytes:
        """Bytes of the serial line that arrive together; the answers to complete frames."""
        answers = b""
        for byte in data:
            answers += self._answer(self._library.board_receive(self._host, byte, now & 0xFFFFFFFF))
        return answers

    def handle(self, request: bytes, now: int) -> bytes:
        """One request without address and checksum, as in Modbus TCP."""
        answer = ctypes.create_string_buffer(256)
        size = self._library.board_handle(
            self._host, request, len(request), answer, now & 0xFFFFFFFF
        )
        return answer.raw[:size]

    @property
    def released(self) -> bool:
        return bool(self._library.board_released(self._host))

    def close(self) -> None:
        if self._host:
            self._library.board_free(self._host)
            self._host = None
