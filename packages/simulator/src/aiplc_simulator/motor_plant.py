"""Minimal test plant: a motor with run feedback, served over Modbus TCP.

B1 uses it to prove a compiled program runs on the real runtime and drives real outputs. It is
the seed of B2's Modbus link, not a reference plant: no physics, no fault catalogue.

I/O map (Modbus address -> IEC location, as the runtime's Modbus master maps it; ADR-0004):

==========  =================  ===========  ======================================
Tag         Modbus table       Address      IEC location in the PLC program
==========  =================  ===========  ======================================
START_PB    discrete input     0            ``%IX0.0`` (pushbutton, normally open)
STOP_PB     discrete input     1            ``%IX0.1`` (pushbutton, normally open)
ESTOP       discrete input     2            ``%IX0.2`` (true while pressed)
RUN_FB      discrete input     3            ``%IX0.3`` (contactor auxiliary contact)
MOTOR       coil               0            ``%QX0.0`` (motor contactor)
FAULT       coil               1            ``%QX0.1`` (fault lamp)
==========  =================  ===========  ======================================
"""

from __future__ import annotations

import asyncio
import contextlib
from dataclasses import dataclass
from typing import Final, Literal

from aiplc_simulator.modbus_slave import IoImage, ModbusSlaveServer

InputTag = Literal["START_PB", "STOP_PB", "ESTOP", "RUN_FB"]
OutputTag = Literal["MOTOR", "FAULT"]

INPUTS: Final[dict[InputTag, int]] = {"START_PB": 0, "STOP_PB": 1, "ESTOP": 2, "RUN_FB": 3}
OUTPUTS: Final[dict[OutputTag, int]] = {"MOTOR": 0, "FAULT": 1}


@dataclass
class MotorTestPlant:
    """Motor whose run feedback follows the contactor after ``feedback_delay_s``.

    Set ``feedback_healthy = False`` to model a motor that never confirms it is running.
    """

    feedback_delay_s: float = 0.1
    feedback_healthy: bool = True

    def __post_init__(self) -> None:
        self.image = IoImage.sized(bits=16, registers=8)
        self._energised_for = 0.0

    def set_input(self, tag: InputTag, value: bool) -> None:
        self.image.discrete_inputs[INPUTS[tag]] = value

    def output(self, tag: OutputTag) -> bool:
        return self.image.coils[OUTPUTS[tag]]

    def step(self, dt: float) -> None:
        """Advance the plant by ``dt`` seconds."""
        if self.output("MOTOR"):
            self._energised_for += dt
        else:
            self._energised_for = 0.0
        running = self._energised_for >= self.feedback_delay_s and self.feedback_healthy
        self.set_input("RUN_FB", running)

    async def run(self, server: ModbusSlaveServer, period_s: float = 0.01) -> None:
        """Serve the plant and step it every ``period_s`` until cancelled."""
        async with server:
            await self.simulate(period_s)

    async def simulate(self, period_s: float = 0.01) -> None:
        """Step the plant every ``period_s`` in real time until cancelled.

        Use it when the caller serves :attr:`image` itself (for example, to learn the port
        before the plant starts).
        """
        loop = asyncio.get_running_loop()
        last = loop.time()
        with contextlib.suppress(asyncio.CancelledError):
            while True:
                await asyncio.sleep(period_s)
                now = loop.time()
                self.step(now - last)
                last = now
