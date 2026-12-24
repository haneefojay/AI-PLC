"""Try the link between the runtime at the rig and the I/O board, before anything is wired.

It loads a small program that has no outputs and watches the emergency stop. That input is normally
closed, so it reads TRUE only while the board answers and is released. The runtime itself does not
say whether the link works (docs/spikes/b9-site-link.md section 4).

Guide: docs/guides/rig-serial-test.md. The firmware is the build without pins.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass

from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.logging import configure_logging
from aiplc_core.modules import deployments
from aiplc_plc.compiler import CompiledProgram
from aiplc_plc.debug import watched_variables
from aiplc_plc.errors import PlcError, ProgramNotDeployableError
from aiplc_plc.packaging import ProgramPackager
from aiplc_plc.runtime import OpenPlcV4Adapter, RuntimeState
from aiplc_simulator.board import BoardError
from aiplc_simulator.link import board_device
from aiplc_simulator.loader import Plant, PlantDefinitionError
from aiplc_simulator.target import TargetProfile, TargetProfileError, plant_profile
from aiplc_worker.site import missing_settings, open_site

Compile = Callable[[str], object]
Report = Callable[[str], None]

FIRST_SIGNAL_SECONDS = 20.0
SAMPLE_SECONDS = 0.25

HINT_NO_SIGNAL = """The board never answered. Check, in this order:
  1. The board's lamp. Slow blinking: it runs. Dark or fast blinking: load the firmware again.
  2. That the runtime can open the port. Only its container says so:
     docker compose -f compose.rig.yaml logs rig-runtime | grep "could not open"
  3. The reset problem (step 6): the lamp starts again and again."""
HINT_DROPS = """The link was lost at least once. If nobody pulled the cable, look for the reset
problem first (docs/guides/rig-serial-test.md, step 6), then try another cable and USB port."""


@dataclass(frozen=True)
class LinkResult:
    #: Seconds until the first answer; None: there was none.
    first_signal_s: float | None
    drops: int
    up_at_the_end: bool

    @property
    def ok(self) -> bool:
        return self.first_signal_s is not None and self.drops == 0 and self.up_at_the_end


def link_program(plant: Plant) -> str:
    address = plant.spec.estop_inputs[0].address
    return f"""PROGRAM link_test
  VAR
    ESTOP AT %IX{address // 8}.{address % 8} : BOOL;
    was_up : BOOL;
    drops : INT;
  END_VAR
  IF was_up AND NOT ESTOP AND drops < 30000 THEN
    drops := drops + 1;
  END_IF;
  was_up := ESTOP;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : link_test;
  END_RESOURCE
END_CONFIGURATION
"""


async def try_link(
    runtime: OpenPlcV4Adapter,
    compile_program: Compile,
    plant: Plant,
    profile: TargetProfile,
    link: str,
    *,
    seconds: float,
    report: Report,
) -> LinkResult:
    """Load the program and watch the link. The caller clears the runtime afterwards."""
    compiled = await asyncio.to_thread(compile_program, link_program(plant))
    if not isinstance(compiled, CompiledProgram):
        raise ProgramNotDeployableError("The test program does not compile.")
    watched = watched_variables(compiled.files["debug-map.json"], ["ESTOP", "drops"])
    package = ProgramPackager().package(compiled, [board_device(plant, profile, link)])
    if (await runtime.status()).state is RuntimeState.RUNNING:
        await runtime.stop()
        await runtime.wait_for_state(RuntimeState.STOPPED)
    await runtime.upload(package)
    await runtime.start()
    await runtime.wait_for_state(RuntimeState.RUNNING)
    report("The test program runs. Waiting for the board.")

    start = time.monotonic()
    first: float | None = None
    was_up, drops = False, 0
    async with runtime.debug_reader(watched) as reader:
        while True:
            up, count = (await reader.read()).values
            at = time.monotonic() - start
            if up and first is None:
                first = at
                report(f"{at:6.1f} s  The board answers. Watching for {seconds:.0f} s.")
            elif bool(up) != was_up or int(count) != drops:
                state = "The board answers again." if up else "The board does not answer."
                report(f"{at:6.1f} s  {state} Lost {int(count)} times so far.")
            was_up, drops = bool(up), int(count)
            if first is None and at > FIRST_SIGNAL_SECONDS:
                break
            if first is not None and at > first + seconds:
                break
            await asyncio.sleep(SAMPLE_SECONDS)
    return LinkResult(first, drops, was_up)


async def _run(plant_id: str, seconds: float) -> int:
    settings = get_settings()
    async with open_site(settings) as site:
        worker = site.worker
        await worker.acquire()  # refused while a site worker runs
        try:
            if not await worker.idle():
                print("A program is deployed at this site. Stop it first.", file=sys.stderr)
                return 1
            plant = site.modules.plants.registry.get(plant_id)
            profile = plant_profile(plant)
            link = settings.site_board_link or ""
            print(f"Runtime {settings.site_runtime_url}, board {link}. Nothing may be wired.")
            try:
                result = await try_link(
                    site.runtime,
                    site.modules.toolchain.compiler.compile_for_runtime,
                    plant,
                    profile,
                    link,
                    seconds=seconds,
                    report=lambda line: print(line, flush=True),
                )
            finally:
                await worker.clear()
        finally:
            await worker.release()
    if result.ok:
        print(f"ok  The link held for {seconds:.0f} s without a loss.")
        return 0
    print(HINT_NO_SIGNAL if result.first_signal_s is None else HINT_DROPS)
    return 1


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="python -m aiplc_worker site-link-test")
    parser.add_argument("--plant", default="wastewater-rig")
    parser.add_argument("--seconds", type=float, default=60.0, help="how long to watch the link")
    args = parser.parse_args(argv)
    missing = missing_settings(get_settings())
    if missing:
        print("\n".join(missing), file=sys.stderr)
        return 2
    configure_logging("ERROR", json=False)
    try:
        return asyncio.run(_run(args.plant, args.seconds))
    except (
        PlcError,
        BoardError,
        TargetProfileError,
        PlantDefinitionError,
        deployments.SiteLockedError,
        OSError,
    ) as error:
        print(error, file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
