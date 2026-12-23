"""Deployments harness: the real API, service and site worker on the test database.

``RigRuntime`` stands in for the OpenPLC runtime at the rig: it keeps the uploaded package, its
state and the order of the commands, and a test can break any step. A test runs the worker with
``rig.tick()``, one step of its loop. ``tests/integration`` runs it on the real runtime.
"""

from __future__ import annotations

import asyncio
import dataclasses
import io
import json
import re
import zipfile
from collections.abc import Callable, Generator, Iterator, Sequence
from contextlib import AbstractContextManager, contextmanager, nullcontext
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, cast

import pytest
import yaml
from anyio.from_thread import BlockingPortal
from fastapi.testclient import TestClient
from pyotp.totp import TOTP
from sqlalchemy import Engine

from aiplc_core.kernel.config import Settings
from aiplc_core.modules import deployments
from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.debug import WatchedVariable
from aiplc_plc.errors import (
    RuntimeBuildError,
    RuntimeCommandError,
    RuntimeUnavailableError,
)
from aiplc_plc.runtime import BuildResult, RuntimeState, RuntimeStatus
from aiplc_simulator.registry import PLANTS_DIR_ENV

from ...conftest import BASE_URL, ORIGIN, Harness, make_settings
from ..identity.test_auth import enable_totp
from ..organizations.test_organizations import create_team, join
from ..runs.conftest import Runs, fake_compile, open_runs, write_short_plant

SITE = "lab-rig"
WEB_SECRET = "w" * 32
AT_THE_RIG = ("127.0.0.1", 50000)
PLANT = "motor-start-stop"
SOURCE = """PROGRAM motor_control
  VAR
    START_PB AT %IX0.0 : BOOL;
    ESTOP AT %IX0.2 : BOOL;
    MOTOR AT %QX0.0 : BOOL;
  END_VAR
  MOTOR := (START_PB OR MOTOR) AND ESTOP;
END_PROGRAM
"""
OTHER = SOURCE.replace("motor_control", "motor_control_v2")
MD5 = re.compile(r'PROGRAM_MD5 "([0-9a-f]{32})"')
VERSION = "v4.4.1"


def compile_for_rig(source: str) -> CompiledProgram | CompileResult:
    compiled = fake_compile(source)
    if isinstance(compiled, CompileResult):
        return compiled
    leaves = [{"arrayIdx": 0, "elemIdx": 0, "path": "MAIN_INST.ESTOP", "type": "BOOL"}]
    files = {**compiled.files, "debug-map.json": json.dumps({"leaves": leaves})}
    return dataclasses.replace(compiled, files=files)


@dataclass
class RigRuntime:
    state: RuntimeState = RuntimeState.EMPTY
    #: What the loaded package holds: the MD5 of its program and its Modbus devices.
    md5: str = ""
    devices: list[Any] = field(default_factory=list[Any])
    log: list[str] = field(default_factory=list[str])
    runtime_version: str = VERSION
    unreachable: bool = False
    #: ``stop`` is answered, and the program runs on.
    stuck: bool = False
    #: The program crashed: ``ERROR`` survives a stop, as in the real runtime.
    crashed: bool = False
    build_fails: bool = False
    start_fails: bool = False
    #: The runtime runs something else than what was uploaded.
    runs_other: bool = False
    board_answers: bool = True
    #: Set by a test that wants to act while a build is going on.
    building: asyncio.Event | None = None
    finish_build: asyncio.Event | None = None

    def _reach(self) -> None:
        if self.unreachable:
            raise RuntimeUnavailableError("The PLC runtime does not answer.")

    async def version(self) -> str:
        self._reach()
        return self.runtime_version

    async def upload(self, package: bytes) -> BuildResult:
        self._reach()
        if self.building is not None and self.finish_build is not None:
            self.building.set()
            await self.finish_build.wait()
        if self.build_fails:
            raise RuntimeBuildError("The build failed.")
        with zipfile.ZipFile(io.BytesIO(package)) as archive:
            names = archive.namelist()
            found = MD5.search(archive.read("defines.h").decode())
            assert found is not None
            self.md5 = found.group(1)
            path = "conf/modbus_master.json"
            self.devices = json.loads(archive.read(path)) if path in names else []
        self.crashed = False
        self.state = RuntimeState.STOPPED
        self.log.append("upload" if self.devices else "clear")
        return BuildResult(duration_ms=1, logs=[], runtime_version=VERSION, runtime_image="x")

    async def start(self) -> None:
        self._reach()
        if self.start_fails:
            raise RuntimeCommandError("The program did not start.")
        self.state = RuntimeState.RUNNING
        self.log.append("start")

    async def stop(self) -> None:
        self._reach()
        self.log.append("stop")
        if self.crashed:
            self.state = RuntimeState.ERROR
        elif not self.stuck:
            self.state = RuntimeState.STOPPED

    async def status(self) -> RuntimeStatus:
        self._reach()
        return RuntimeStatus(state=self.state, switch_position=None, raw="")

    async def program_md5(self) -> str:
        self._reach()
        assert self.state is RuntimeState.RUNNING
        return "0" * 32 if self.runs_other else self.md5

    async def read_once(self, watched: Sequence[WatchedVariable]) -> tuple[bool | int, ...]:
        return tuple(self.board_answers for _ in watched)


@dataclass
class Rig:
    runs: Runs
    runtime: RigRuntime
    worker: deployments.SiteWorker
    profile: dict[str, Any]
    org_id: str = ""
    totps: dict[int, TOTP] = field(default_factory=dict[int, TOTP])
    codes: dict[int, list[str]] = field(default_factory=dict[int, list[str]])
    _browsers: list[TestClient] = field(default_factory=list[TestClient])

    @property
    def harness(self) -> Harness:
        return self.runs.harness

    @property
    def portal(self) -> BlockingPortal:
        return self.runs.portal

    def at(self, client: TestClient, address: tuple[str, int] = AT_THE_RIG) -> TestClient:
        """The same browser session through the site's web server, which saw ``address``."""
        headers = {
            "Origin": ORIGIN,
            "X-Forwarded-For": address[0],
            "X-Aiplc-Site-Proof": WEB_SECRET,
        }
        browser = TestClient(
            self.harness.app, base_url=BASE_URL, headers=headers, client=("127.0.0.1", 40000)
        )
        browser.portal = self.portal
        browser.cookies = client.cookies
        self._browsers.append(browser)
        return browser

    def tick(self) -> None:
        self.portal.call(self.worker.tick)

    def ticks(self, count: int = 3) -> None:
        for _ in range(count):
            self.tick()

    # --- people ---------------------------------------------------------------------------

    def owner(self) -> TestClient:
        """The owner of a team, at the rig, with a second factor proved just now."""
        ada = self.harness.user("ada@example.com")
        self.org_id = str(create_team(ada)["id"])
        self.switch(ada)
        at_the_rig = self.at(ada)
        self.prove(at_the_rig)
        return at_the_rig

    def member(self, owner: TestClient, email: str, role: str = "member") -> TestClient:
        found = join(self.harness, owner, self.org_id, email, role)
        self.switch(found)
        return found

    def switch(self, client: TestClient) -> None:
        body = {"organization_id": self.org_id}
        response = client.put("/v1/me/active-organization", json=body)
        assert response.status_code == 200, response.text

    def prove(self, client: TestClient) -> None:
        totp, codes = enable_totp(self.harness, client)
        self.totps[id(client.cookies)] = totp
        self.codes[id(client.cookies)] = codes

    # --- the flow -------------------------------------------------------------------------

    def target(self, client: TestClient) -> dict[str, Any]:
        response = client.post("/v1/targets", json={"profile": self.profile})
        assert response.status_code == 201, response.text
        body: dict[str, Any] = response.json()
        return body

    def passed_run(
        self, client: TestClient, source: str = SOURCE, project: str | None = None
    ) -> dict[str, Any]:
        project = project or self.runs.project(client)
        program = self.runs.program(client, project, source)
        run = self.runs.create(client, program["id"], plant_id=PLANT)
        self.verdict(run["id"])
        return {**run, "program": program}

    def verdict(self, run_id: str, status: str = "passed") -> None:
        """A verdict without the 10 s of the run. Only a test can: it lifts the triggers."""
        used = {
            "compiler": {"name": "strucpp", "version": "1.0.0"},
            "runtime": {"version": VERSION},
        }
        self.harness.sql("ALTER TABLE runs DISABLE TRIGGER USER")
        self.harness.sql(
            "UPDATE runs SET status = CAST(:status AS text), finished_at = now(),"
            " failure_category = "
            " CASE CAST(:status AS text) WHEN 'failed' THEN 'assertions_failed' END,"
            " provenance = provenance || CAST(:used AS jsonb) WHERE id = :id",
            id=run_id,
            status=status,
            used=json.dumps(used),
        )
        self.harness.sql("ALTER TABLE runs ENABLE TRIGGER USER")

    def ask(self, client: TestClient, run_id: str, target_id: str) -> Any:
        return client.post("/v1/deployments", json={"run_id": run_id, "target_id": target_id})

    def request(self, client: TestClient, run_id: str, target_id: str) -> dict[str, Any]:
        response = self.ask(client, run_id, target_id)
        assert response.status_code == 201, response.text
        body: dict[str, Any] = response.json()
        return body

    def review(self, client: TestClient, deployment_id: str) -> dict[str, Any]:
        response = client.post(f"/v1/deployments/{deployment_id}/approval-token")
        assert response.status_code == 201, response.text
        body: dict[str, Any] = response.json()
        return body

    def send_approval(self, client: TestClient, review: dict[str, Any], **changes: Any) -> Any:
        deployment = review["deployment"]
        body = {
            "token": review["token"],
            "program_name": deployment["program_name"],
            "program_version": deployment["program_version"],
            "at_rig": True,
            **changes,
        }
        return client.post(f"/v1/deployments/{deployment['id']}/approve", json=body)

    def approve(self, client: TestClient, deployment_id: str) -> dict[str, Any]:
        response = self.send_approval(client, self.review(client, deployment_id))
        assert response.status_code == 202, response.text
        body: dict[str, Any] = response.json()
        return body

    def get(self, client: TestClient, deployment_id: str) -> dict[str, Any]:
        response = client.get(f"/v1/deployments/{deployment_id}")
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        return body

    def stop(self, client: TestClient, deployment_id: str) -> dict[str, Any]:
        response = client.post(f"/v1/deployments/{deployment_id}/stop")
        assert response.status_code == 202, response.text
        body: dict[str, Any] = response.json()
        return body

    def running(
        self, client: TestClient, target_id: str, source: str = SOURCE, project: str | None = None
    ) -> dict[str, Any]:
        """A deployment that runs."""
        run = self.passed_run(client, source, project)
        deployment = self.request(client, run["id"], target_id)
        self.approve(client, deployment["id"])
        self.tick()
        found = self.get(client, deployment["id"])
        assert found["status"] == "running", found
        return found


def rig_profile(plant: dict[str, Any]) -> dict[str, Any]:
    points: list[dict[str, Any]] = []
    for io_point in plant["io"]:
        point = {key: io_point[key] for key in ("tag", "type", "direction", "address")}
        point["pin"] = None
        if io_point["direction"] == "input":
            point |= {"true_level": None, "pull_up": None}
        else:
            point |= {"class": io_point["class"], "on_level": None}
        points.append(point)
    return {
        "version": 1,
        "name": "Motor bench",
        "plant": PLANT,
        "board": {"type": "simulated", "baud": 115200, "slave_id": 1, "watchdog_ms": 500},
        "points": points,
    }


@pytest.fixture
def rig_plants(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The short motor plant with an E-stop that a broken wire presses."""
    directory = tmp_path / "plants"
    write_short_plant(directory)
    path = directory / PLANT / "plant.yaml"
    document: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))
    next(p for p in document["io"] if p["tag"] == "ESTOP")["active"] = "low"
    path.write_text(yaml.safe_dump(document), encoding="utf-8")
    monkeypatch.setenv(PLANTS_DIR_ENV, str(directory))
    return directory


@contextmanager
def open_rig(
    db: Engine,
    settings: Settings,
    plants: Path,
    connect: Callable[[Runs], AbstractContextManager[deployments.SiteRuntime]],
    compile_program: Callable[[str], CompiledProgram | CompileResult],
    *,
    board_link: str = "tcp:127.0.0.1:5020",
    poll_seconds: float = 0.01,
    stop_timeout_seconds: float = 0.2,
) -> Generator[Rig]:
    with open_runs(db, settings) as opened, connect(opened) as runtime:
        kernel, modules = opened.harness.app.state.kernel, opened.harness.app.state.modules
        worker = deployments.SiteWorker(
            site_id=SITE,
            board_link=board_link,
            engine=kernel.engine,
            session_factory=kernel.session_factory,
            service=modules.deployments.deployments,
            runs=modules.runs,
            plants=modules.plants.registry,
            runtime=runtime,
            compile_program=compile_program,
            stop_timeout_seconds=stop_timeout_seconds,
            poll_seconds=poll_seconds,
        )
        document = yaml.safe_load((plants / PLANT / "plant.yaml").read_text(encoding="utf-8"))
        # The real runtime has none of the switches of ``RigRuntime``; its tests use none.
        found = Rig(opened, cast("RigRuntime", runtime), worker, rig_profile(document))
        yield found
        for browser in found._browsers:  # pyright: ignore[reportPrivateUsage]
            browser.close()


@pytest.fixture
def rig(db: Engine, database_url: str, redis_url: str, rig_plants: Path) -> Iterator[Rig]:
    settings = make_settings(database_url, redis_url, site_id=SITE, site_web_secret=WEB_SECRET)
    runtime = RigRuntime()
    with open_rig(
        db, settings, rig_plants, lambda _: nullcontext(runtime), compile_for_rig
    ) as opened:
        yield opened
