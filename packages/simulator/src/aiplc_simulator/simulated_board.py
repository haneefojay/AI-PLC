"""A simulated I/O board with a simulated plant behind it: the rig without hardware.

The runtime polls it like the Mega, over Modbus TCP or over a serial line (a pseudo-terminal). The
board's logic is the firmware's own (:mod:`aiplc_simulator.board`), so pulling the cable or
resetting the board does here what it does on the rig. The plant runs in real time and has no
scenario: buttons are pressed by hand (``aiplc-sim board``) or by a test.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import random
import struct
import time
import tty
from types import TracebackType
from typing import Self

from aiplc_simulator.board import BoardCore, wires
from aiplc_simulator.components import ComponentSet
from aiplc_simulator.engine import REGISTER_MAX, IoValue
from aiplc_simulator.loader import Plant
from aiplc_simulator.target import TargetProfile

MBAP = struct.Struct(">HHHB")
MAX_PDU = 253
POLL_SECONDS = 0.005
#: How long the Mega's boot loader keeps the board silent after a reset.
BOOT_SECONDS = 1.0


class LivePlant:
    """A plant that runs as long as the program does, and keeps no samples."""

    def __init__(self, plant: Plant, *, seed: int = 0) -> None:
        self.plant = plant
        spec = plant.spec
        self.step_s = spec.timing.step_ms / 1000
        self._io = {point.tag: point for point in spec.io}
        generator = random.Random(seed)  # noqa: S311 - simulation noise, not security
        self.components = ComponentSet.build(spec.components, self._io, generator, {})
        self.operator: dict[str, IoValue] = {
            point.tag: point.rest_value for point in spec.operator_inputs()
        }
        self.outputs: dict[str, IoValue] = {
            point.tag: False for point in spec.io if point.direction == "output"
        }
        self.components.sense()

    def step(self) -> None:
        self.components.step(self.step_s, self.outputs)

    def value(self, tag: str) -> IoValue:
        """An input as the plant drives it now."""
        if tag in self.operator:
            return self.operator[tag]
        value = self.components.drives().get(tag, False)
        if self._io[tag].type == "INT":
            return max(0, min(REGISTER_MAX, int(value)))
        return bool(value)

    def press(self, tag: str) -> None:
        self.operator[tag] = self._io[tag].pressed_value

    def release(self, tag: str) -> None:
        self.operator[tag] = self._io[tag].rest_value


class SimulatedBoard:
    """The board with its plant. ``async with`` runs both in real time."""

    def __init__(self, plant: Plant, profile: TargetProfile, *, seed: int = 0) -> None:
        self.live = LivePlant(plant, seed=seed)
        no_pins = bool(profile.blank_values())
        found = wires(profile, plant, no_pins=no_pins)
        self.slave_id = profile.board.slave_id
        self._by_pin = {wire.pin: wire for wire in found}
        self._core = BoardCore(
            found,
            slave_id=self.slave_id,
            watchdog_ms=profile.board.watchdog_ms,
            no_pins=no_pins,
            write=self._write,
            read=self._read,
        )
        #: False: the cable is out. The board hears nothing and its answers get lost.
        self.plugged = True
        self._booting_until = 0.0
        self._tasks: list[asyncio.Task[None]] = []
        self._server: asyncio.Server | None = None
        self._clients: set[asyncio.StreamWriter] = set()
        self._master: int | None = None
        self._slave: int | None = None
        self.serial_path: str | None = None
        self.requests = 0

    # --- pins -----------------------------------------------------------------------------

    def _write(self, pin: int, high: bool) -> None:
        wire = self._by_pin[pin]
        self.live.outputs[wire.point.tag] = high == wire.high

    def _read(self, pin: int, analog: bool) -> int:
        wire = self._by_pin[pin]
        value = self.live.value(wire.point.tag)
        if not analog:
            return int(bool(value) == wire.high)
        scale = wire.scale
        rise = scale.value_max - scale.value_min
        if rise == 0:
            return scale.adc_min
        reading = (int(value) - scale.value_min) * (scale.adc_max - scale.adc_min) / rise
        return max(0, min(0xFFFF, round(reading) + scale.adc_min))

    # --- what a person does ---------------------------------------------------------------

    def reset(self) -> None:
        """The reset button, or a cable that is plugged in again."""
        self._core.begin(self._now())
        self._booting_until = time.monotonic() + BOOT_SECONDS

    @property
    def released(self) -> bool:
        return self._core.released

    def outputs_on(self) -> list[str]:
        return [tag for tag, on in self.live.outputs.items() if on]

    # --- running --------------------------------------------------------------------------

    @staticmethod
    def _now() -> int:
        return int(time.monotonic() * 1000)

    @property
    def _hears(self) -> bool:
        return self.plugged and time.monotonic() >= self._booting_until

    async def __aenter__(self) -> Self:
        self._core.begin(self._now())
        self._tasks = [asyncio.create_task(self._run_plant()), asyncio.create_task(self._run())]
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        for task in self._tasks:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if self._server is not None:
            self._server.close()
            for writer in self._clients:
                writer.close()
        if self._master is not None:
            asyncio.get_running_loop().remove_reader(self._master)
            os.close(self._master)
        if self._slave is not None:
            os.close(self._slave)
        self._core.close()

    async def _run_plant(self) -> None:
        start, steps = time.monotonic(), 0
        while True:
            self.live.step()
            steps += 1
            await asyncio.sleep(max(0.0, start + steps * self.live.step_s - time.monotonic()))

    async def _run(self) -> None:
        while True:
            answer = self._core.poll(self._now())
            if answer and self._master is not None and self._hears:
                os.write(self._master, answer)
            await asyncio.sleep(POLL_SECONDS)

    # --- links ----------------------------------------------------------------------------

    async def listen(self, host: str = "127.0.0.1", port: int = 0) -> int:
        """Answer Modbus TCP. Returns the port."""
        self._server = await asyncio.start_server(self._serve, host, port)
        return int(self._server.sockets[0].getsockname()[1])

    async def _serve(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self._clients.add(writer)
        with contextlib.suppress(asyncio.IncompleteReadError, ConnectionError):
            while True:
                transaction, protocol, length, unit = MBAP.unpack(
                    await reader.readexactly(MBAP.size)
                )
                if protocol != 0 or not 2 <= length <= MAX_PDU + 1:
                    break
                request = await reader.readexactly(length - 1)
                if not self._hears or unit != self.slave_id:
                    continue
                self.requests += 1
                answer = self._core.handle(request, self._now())
                writer.write(MBAP.pack(transaction, 0, len(answer) + 1, unit) + answer)
                await writer.drain()
        self._clients.discard(writer)
        writer.close()

    def open_serial(self) -> str:
        """Answer Modbus RTU on a pseudo-terminal. Returns the path of the port."""
        self._master, self._slave = os.openpty()
        tty.setraw(self._master)
        tty.setraw(self._slave)
        os.set_blocking(self._master, False)
        self.serial_path = os.ttyname(self._slave)
        asyncio.get_running_loop().add_reader(self._master, self._read_serial)
        return self.serial_path

    def _read_serial(self) -> None:
        if self._master is None:
            return
        try:
            data = os.read(self._master, 512)
        except (BlockingIOError, OSError):
            return
        if not self._hears:
            return
        answer = self._core.receive(data, self._now())
        if answer:
            self.requests += 1
            os.write(self._master, answer)
