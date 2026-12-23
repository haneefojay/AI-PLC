"""The simulated board from outside: Modbus TCP, a serial port, the gateway, the command line."""

from __future__ import annotations

import asyncio
import os
import struct
import sys
import time
from collections.abc import AsyncIterator, Callable

import pytest

from aiplc_simulator.board import REPOSITORY
from aiplc_simulator.cli import (
    _board_command,  # pyright: ignore[reportPrivateUsage]
)
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.simulated_board import SimulatedBoard
from aiplc_simulator.target import read_target_profile

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="needs pseudo-terminals")

RIG = PlantRegistry(REPOSITORY / "plants").get("wastewater-rig")
PROFILE = read_target_profile(REPOSITORY / "plants" / "wastewater-rig" / "profile.yaml")
GATEWAY = REPOSITORY / "firmware" / "mega-io" / "tools" / "serial_gateway.py"
READ_INPUTS = b"\x02\x00\x00\x00\x09"
ALL_OFF = b"\x0f\x00\x00\x00\x07\x01\x00"
PUMP_ON = b"\x0f\x00\x00\x00\x07\x01\x01"


@pytest.fixture
async def board() -> AsyncIterator[SimulatedBoard]:
    async with SimulatedBoard(RIG, PROFILE) as running:
        yield running


class Master:
    """A Modbus TCP master as patient as the runtime."""

    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self._reader, self._writer = reader, writer
        self._transaction = 0

    async def ask(self, request: bytes) -> bytes | None:
        self._transaction += 1
        header = struct.pack(">HHHB", self._transaction, 0, len(request) + 1, 1)
        self._writer.write(header + request)
        try:
            async with asyncio.timeout(0.5):
                while True:
                    answer = struct.unpack(">HHHB", await self._reader.readexactly(7))
                    pdu = await self._reader.readexactly(answer[2] - 1)
                    if answer[0] == self._transaction:
                        return pdu
        except TimeoutError:
            return None

    async def cycle(self, command: bytes, until: Callable[[], bool], seconds: float = 3) -> None:
        end = time.monotonic() + seconds
        while not until():
            assert time.monotonic() < end, "too late"
            await self.ask(command)
            await self.ask(READ_INPUTS)
            await asyncio.sleep(0.03)


async def connect(port: int) -> Master:
    return Master(*await asyncio.open_connection("127.0.0.1", port))


async def lose_and_find_the_link(board: SimulatedBoard, master: Master) -> None:
    """The rules of the board, seen by a master, with a pump running."""
    await master.cycle(ALL_OFF, lambda: board.released)
    await master.ask(PUMP_ON)
    assert board.outputs_on() == ["P1_FEED"]
    board.plugged = False
    assert await master.ask(PUMP_ON) is None
    await asyncio.sleep(0.1)
    assert board.outputs_on() == []
    board.plugged = True
    end = time.monotonic() + 1
    while time.monotonic() < end:
        assert await master.ask(PUMP_ON) == PUMP_ON[:5]
        assert await master.ask(READ_INPUTS) == b"\x02\x02\x00\x00"
        assert board.outputs_on() == []
    await master.cycle(ALL_OFF, lambda: board.released)


async def test_over_tcp(board: SimulatedBoard) -> None:
    master = await connect(await board.listen())
    await lose_and_find_the_link(board, master)
    before = board.live.components.states()
    await master.cycle(PUMP_ON, lambda: board.live.components.states() != before)
    board.reset()
    assert board.outputs_on() == [] and not board.released
    assert await master.ask(READ_INPUTS) is None, "a Mega says nothing while it boots"


async def test_over_a_serial_port_through_the_gateway(board: SimulatedBoard) -> None:
    path = board.open_serial()
    gateway = await asyncio.create_subprocess_exec(
        sys.executable,
        str(GATEWAY),
        path,
        "--tcp-port",
        "0",
        stdout=asyncio.subprocess.PIPE,
    )
    try:
        assert gateway.stdout is not None
        line = (await asyncio.wait_for(gateway.stdout.readline(), 10)).decode()
        port = int(line.split(":")[1].split()[0])
        assert b"is open" in await asyncio.wait_for(gateway.stdout.readline(), 10)
        master = await connect(port)
        await asyncio.sleep(0.3)
        assert board.requests == 0, "the gateway sends nothing of its own"
        await lose_and_find_the_link(board, master)
        asked = board.requests
        await asyncio.sleep(0.7)
        assert board.requests == asked and not board.released, "a silent master is silence"
        assert await master.ask(b"\x03\x00\x00\x00\x01") == b"\x83\x01"
    finally:
        gateway.terminate()
        await gateway.wait()


async def test_the_command_line_presses_buttons_and_pulls_the_cable(board: SimulatedBoard) -> None:
    master = await connect(await board.listen())
    await master.cycle(ALL_OFF, lambda: board.released)
    assert await _board_command(board, "status") == "released; on: nothing"
    assert "START_PB" in await _board_command(board, "press NOTHING")
    await _board_command(board, "hold ESTOP")
    answer = await master.ask(READ_INPUTS)
    assert answer is not None and not answer[2] >> 2 & 1
    await _board_command(board, "release ESTOP")
    answer = await master.ask(READ_INPUTS)
    assert answer is not None and answer[2] >> 2 & 1
    await _board_command(board, "unplug")
    await asyncio.sleep(0.7)
    assert await _board_command(board, "status") == "safe state, every output off; on: nothing"
    await _board_command(board, "plug")
    assert board.plugged
    assert "press TAG" in await _board_command(board, "help")


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="counts files in /proc")
async def test_it_leaves_no_file_open() -> None:
    before = len(os.listdir("/proc/self/fd"))
    for _ in range(3):
        async with SimulatedBoard(RIG, PROFILE) as board:
            board.open_serial()
            await board.listen()
    await asyncio.sleep(0.1)
    assert len(os.listdir("/proc/self/fd")) <= before
