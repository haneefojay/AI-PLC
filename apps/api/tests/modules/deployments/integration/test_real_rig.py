"""Deploy, stop and fail safe on the real runtime with the simulated board (``-m integration``).

The board runs the firmware's own logic with a live plant behind it, so this is the rig without its
wires (deploy-protocol.md sections 6 and 7). Needs ``make compiler-image``, ``make plc-up`` and the
test services. It restarts the runtime's container.
"""

from __future__ import annotations

import socket
import subprocess
import time
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from aiplc_core.kernel.config import Settings
from aiplc_plc.runtime import OpenPlcV4Adapter, tls_verification
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.simulated_board import SimulatedBoard
from aiplc_simulator.target import load_target_profile

from ....conftest import make_settings
from ...runs.conftest import Runs
from ..conftest import PLANT, SITE, WEB_SECRET, Rig, open_rig, rig_profile

pytestmark = pytest.mark.integration

PROGRAM = """PROGRAM motor_control
  VAR
    START_PB AT %IX0.0 : BOOL;
    STOP_PB AT %IX0.1 : BOOL;
    ESTOP AT %IX0.2 : BOOL;
    MOTOR AT %QX0.0 : BOOL;
  END_VAR
  MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB AND ESTOP;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : motor_control;
  END_RESOURCE
END_CONFIGURATION
"""


def until(check: Callable[[], bool], seconds: float, what: str) -> float:
    start = time.monotonic()
    while not check():
        assert time.monotonic() - start < seconds, f"not within {seconds} s: {what}"
        time.sleep(0.02)
    return time.monotonic() - start


def stays(check: Callable[[], bool], seconds: float, what: str) -> None:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        assert check(), f"did not last {seconds} s: {what}"
        time.sleep(0.02)


@dataclass
class Bench:
    rig: Rig
    board: SimulatedBoard
    owner: TestClient
    container: str

    @property
    def motor(self) -> bool:
        return "MOTOR" in self.board.outputs_on()

    def _call(self, action: Callable[..., Any], *arguments: Any) -> None:
        self.rig.portal.call(action, *arguments)

    def press(self, tag: str) -> None:
        self._call(self.board.live.press, tag)
        time.sleep(0.3)
        self._call(self.board.live.release, tag)

    def start_motor(self) -> None:
        until(lambda: self.board.released, 5, "the board is released")
        time.sleep(0.2)
        self.press("START_PB")
        until(lambda: self.motor, 2, "the motor runs")

    def stays_off_until_start(self) -> None:
        until(lambda: self.board.released, 15, "the board is released again")
        stays(lambda: not self.motor, 3, "the motor stays off")
        self.start_motor()

    def docker(self, *arguments: str) -> None:
        command = ["docker", *arguments, self.container]
        subprocess.run(command, check=True, capture_output=True, timeout=60)  # noqa: S603


def container_at(url: str) -> str:
    port = urlsplit(url).port
    command = ["docker", "ps", "-q", "--filter", f"publish={port}"]
    found = subprocess.run(command, check=True, capture_output=True, text=True, timeout=30)  # noqa: S603
    assert found.stdout.strip(), f"no container publishes port {port} (make plc-up)"
    return found.stdout.split()[0]


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("0.0.0.0", 0))  # noqa: S104 - the container reaches it from its own network
        return int(probe.getsockname()[1])


@pytest.fixture
def bench(db: Engine, database_url: str, redis_url: str, rig_plants: Path) -> Iterator[Bench]:
    real = Settings()
    assert real.plc_runtime_password is not None
    adapter = OpenPlcV4Adapter(
        real.plc_runtime_url,
        username=real.plc_runtime_username,
        password=real.plc_runtime_password.get_secret_value(),
        image=real.plc_runtime_image,
        verify=tls_verification(real.plc_runtime_ca_file, verify=real.plc_runtime_tls_verify),
    )
    port = free_port()
    settings = make_settings(database_url, redis_url, site_id=SITE, site_web_secret=WEB_SECRET)
    plant = PlantRegistry(rig_plants).get(PLANT)
    profile = load_target_profile(rig_profile(plant.document))
    board = SimulatedBoard(plant, profile)
    compilers: list[Any] = []

    def connect(runs: Runs) -> AbstractContextManager[OpenPlcV4Adapter]:
        compilers.append(runs.harness.app.state.modules.toolchain.compiler)
        return runs.portal.wrap_async_context_manager(adapter)

    with (
        open_rig(
            db,
            settings,
            rig_plants,
            connect,
            lambda source: compilers[0].compile_for_runtime(source),
            board_link=f"tcp:host.docker.internal:{port}",
            poll_seconds=0.1,
            stop_timeout_seconds=10,
        ) as rig,
        rig.portal.wrap_async_context_manager(board),
    ):
        rig.portal.call(board.listen, "0.0.0.0", port)  # noqa: S104 - as above
        rig.portal.call(rig.worker.prepare)
        owner = rig.owner()
        yield Bench(rig, board, owner, container_at(real.plc_runtime_url))
        rig.portal.call(adapter.stop)


def test_a_program_runs_the_rig_and_every_failure_is_safe(bench: Bench) -> None:
    rig, owner, board = bench.rig, bench.owner, bench.board
    target = rig.target(owner)
    assert board.outputs_on() == [] and not board.released

    def board_status() -> str:
        rig.portal.call(rig.worker.refresh_status)
        status = owner.get(f"/v1/targets/{target['id']}/status").json()
        assert (status["runtime"], status["program"]) == ("running", "deployed"), status
        return str(status["board"])

    # Approved, deployed, confirmed by the runtime itself.
    deployment = rig.running(owner, target["id"], PROGRAM)
    until(lambda: board.released, 5, "the board is released")
    stays(lambda: not bench.motor, 1, "nothing moves before START")
    bench.start_motor()
    assert board_status() == "ok"

    # The E-stop, and nothing moves when it is let go.
    rig.portal.call(board.live.press, "ESTOP")
    until(lambda: not bench.motor, 1, "the E-stop stops the motor")
    rig.portal.call(board.live.release, "ESTOP")
    stays(lambda: not bench.motor, 1, "the motor stays off")
    bench.start_motor()

    # The cable is pulled while the motor runs, and plugged in again without a reset: the runtime
    # still commands the motor on.
    board.plugged = False
    assert until(lambda: not bench.motor, 2, "the board switches off by itself") < 1
    time.sleep(1)
    board.plugged = True
    bench.stays_off_until_start()

    # The cable stays out. The runtime gives up after some seconds, and the status says so.
    board.plugged = False
    until(lambda: board_status() == "no_signal", 20, "the status shows that the board is gone")
    assert not bench.motor
    board.plugged = True
    bench.stays_off_until_start()
    assert board_status() == "ok"

    # The board restarts.
    rig.portal.call(board.reset)
    assert not bench.motor
    bench.stays_off_until_start()

    # The runtime dies without a word, and its container starts again with the same program.
    bench.docker("kill")
    assert until(lambda: not bench.motor, 2, "the board switches off by itself") < 1
    bench.docker("start")
    until(lambda: board.released, 60, "the program runs again")
    bench.stays_off_until_start()

    # Stop: the motor is off, and the stopped program does not come back with the runtime.
    rig.stop(owner, deployment["id"])
    rig.tick()
    assert rig.get(owner, deployment["id"])["status"] == "stopped"
    until(lambda: not bench.motor, 2, "the motor is off")
    rig.tick()  # loads the empty program
    asked = board.requests
    bench.docker("restart")
    time.sleep(15)
    assert board.requests == asked, "the old program would poll the board"
    assert not board.released and board.outputs_on() == []


def test_a_replaced_program_and_a_wrong_toolchain(bench: Bench) -> None:
    rig, owner = bench.rig, bench.owner
    target = rig.target(owner)
    first = rig.running(owner, target["id"], PROGRAM)
    bench.start_motor()

    second = rig.running(owner, target["id"], PROGRAM.replace("motor_control", "motor_two"))
    assert rig.get(owner, first["id"])["status"] == "stopped"
    bench.stays_off_until_start()

    # The run used another runtime than the one at the rig: the running program stays.
    run = rig.passed_run(owner, PROGRAM.replace("motor_control", "motor_three"))
    rig.harness.sql("ALTER TABLE runs DISABLE TRIGGER USER")
    rig.harness.sql(
        "UPDATE runs SET provenance = jsonb_set(provenance, '{runtime,version}', '\"v0\"')"
        " WHERE id = :id",
        id=run["id"],
    )
    rig.harness.sql("ALTER TABLE runs ENABLE TRIGGER USER")
    third = rig.request(owner, run["id"], target["id"])
    rig.approve(owner, third["id"])
    rig.tick()
    failed = rig.get(owner, third["id"])
    assert (failed["status"], failed["failure"]) == ("failed", "toolchain_changed")
    assert rig.get(owner, second["id"])["status"] == "running"
    assert bench.motor
