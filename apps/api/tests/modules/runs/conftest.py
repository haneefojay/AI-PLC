"""Runs test harness: the real API, run service and executor, with the sandbox in-process.

The sandbox driver (``aiplc_simulator.driver``) runs in the app's event loop instead of a
container, against ``LatchRuntime``: a stand-in for OpenPLC that polls the plant over real
Modbus TCP, so every byte of the line protocol, every trace check and the worker's re-judging
are exercised. The plant is the motor plant cut to two 5 s scenarios (``AIPLC_PLANTS_DIR``).
The Docker suite (``tests/integration``) runs the same flows through real containers.

Runs are not executed when created: the run queue records them, and a test executes them with
``runs.execute(run_id)``, as the run worker would.
"""

from __future__ import annotations

import asyncio
import contextlib
import io
import json
import socket
import time
import uuid
import zipfile
from collections.abc import Awaitable, Callable, Generator, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from types import TracebackType
from typing import Any, BinaryIO, Self, cast

import pytest
import yaml
from anyio.from_thread import BlockingPortal
from fastapi.testclient import TestClient
from pymodbus.client import AsyncModbusTcpClient
from sqlalchemy.engine import Engine

from aiplc_api.main import create_app
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.jobs import create_memory_queue
from aiplc_core.kernel.mail.job import EmailJobContext
from aiplc_core.kernel.mail.sender import MemoryMailSender
from aiplc_core.modules import register_jobs, runs
from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.debug import DebugReadError, DebugReading, WatchedVariable
from aiplc_plc.diagnostics import CompilerIdentity, Diagnostic
from aiplc_plc.errors import CompileTimeoutError, RuntimeBuildError
from aiplc_plc.runtime import BuildResult, RuntimeState, RuntimeStatus
from aiplc_simulator.driver.main import Writer, run_job, serve
from aiplc_simulator.driver.protocol import MAX_INBOUND_LINE, MAX_OUTBOUND_LINE, Job
from aiplc_simulator.registry import PLANTS_DIR_ENV

from ...conftest import BASE_URL, ORIGIN, Harness, make_settings

REPO = Path(__file__).parents[5]
GOOD = "PROGRAM Main\n  (* latch *)\nEND_PROGRAM\n"
BAD = "PROGRAM Main\n  (* BAD: never runs the motor *)\nEND_PROGRAM\n"
BROKEN = "PROGRAM Main\n  SYNTAX ERROR\nEND_PROGRAM\n"
COMPILER = CompilerIdentity(name="strucpp", version="1.0.0")


#: The variables ``LatchReader`` answers for, as the compiler's debug map names them.
DEBUG_LEAVES = [
    {"arrayIdx": 0, "elemIdx": i, "path": f"MAIN_INST.{name}", "type": kind}
    for i, (name, kind) in enumerate(
        [("MOTOR", "BOOL"), ("FEEDBACK_TMR.Q", "BOOL"), ("FEEDBACK_TMR.ET", "TIME")]
    )
]


def write_short_plant(directory: Path) -> None:
    document: dict[str, Any] = yaml.safe_load(
        (REPO / "plants" / "motor-start-stop" / "plant.yaml").read_text(encoding="utf-8")
    )
    document["timing"]["startup_s"] = 0.5
    actions = [
        {"at_s": 0.75, "press": "START_PB", "hold_s": 0.3},
        {"at_s": 3.5, "press": "STOP_PB", "hold_s": 0.3},
    ]
    document["scenarios"] = [
        {"id": "short", "description": "Start, then stop.", "duration_s": 5, "actions": actions},
        {"id": "again", "description": "The same again.", "duration_s": 5, "actions": actions},
    ]
    document["assertions"] = [
        {
            "id": "A1",
            "text": "The motor runs within 0.5 s of START.",
            "expression": "eventually(MOTOR, within: 500ms) after START_PB",
        }
    ]
    document.pop("reference", None)
    plant_dir = directory / "motor-start-stop"
    plant_dir.mkdir(parents=True)
    (plant_dir / "plant.yaml").write_text(yaml.safe_dump(document), encoding="utf-8")


def write_rig_plant(directory: Path) -> None:
    """The same machine with "real" process times: the second scenario is the shorter one."""
    path = directory / "motor-start-stop" / "plant.yaml"
    document: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))
    document |= {"id": "motor-rig", "name": "Motor rig", "rig_time_of": "motor-start-stop"}
    document["scenarios"][0]["duration_s"] = 6
    (directory / "motor-rig").mkdir()
    (directory / "motor-rig" / "plant.yaml").write_text(yaml.safe_dump(document), encoding="utf-8")


def fake_compile(source: str) -> CompiledProgram | CompileResult:
    if "SLOW COMPILE" in source:
        raise CompileTimeoutError("Compilation did not finish within 10 seconds.")
    if "SYNTAX ERROR" in source:
        line = 1 + source[: source.index("SYNTAX ERROR")].count("\n")
        return CompileResult(
            ok=False,
            diagnostics=[Diagnostic(line=line, column=3, severity="error", message="syntax error")],
            compiler=COMPILER,
            duration_ms=1,
            formatted="",
        )
    result = CompileResult(ok=True, diagnostics=[], compiler=COMPILER, duration_ms=1, formatted="")
    configuration = "Main" if "OTHER CONFIGURATION" in source else "CONFIG0"
    return CompiledProgram(
        source=source,
        result=result,
        files={
            "generated.hpp": f"class Configuration_{configuration} : public Base {{}};",
            "debug-map.json": json.dumps({"leaves": DEBUG_LEAVES}),
        },
    )


class LatchReader:
    """The debug interface of ``LatchRuntime``: the motor's state, and a timer that counts."""

    is_open = True

    def __init__(self, runtime: LatchRuntime, watched: Sequence[WatchedVariable]) -> None:
        self._runtime = runtime
        self._names = [variable.name for variable in watched]
        self._reads = 0

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        self.is_open = False

    async def read(self) -> DebugReading:
        if self._runtime.debug == "broken":
            raise DebugReadError("refused")
        self._reads += 1
        timer = True if self._runtime.debug == "lies" else self._reads
        known = {"FEEDBACK_TMR.ET": timer, "MOTOR": self._runtime.running}
        values = tuple(known.get(name, False) for name in self._names)
        return DebugReading(scan=self._reads, values=values)


class LatchRuntime:
    """Polls the plant over Modbus like the runtime's master; a latch is the 'program'.

    A program whose source says ``BAD`` never runs the motor (so A1 fails). ``NO BUILD`` is one
    that the runtime refuses to build, and ``FULL DISK`` one whose build breaks.
    """

    def __init__(self, job: Job, *, poll: bool = True, debug: str = "") -> None:
        self.source = job.program.source
        self.bad = "BAD" in self.source
        self.debug = debug
        self.running = False
        self.poll = poll
        self.state = RuntimeState.STOPPED
        self.port: int | None = None
        self._task: asyncio.Task[None] | None = None

    async def version(self) -> str:
        return "v4.4.1"

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self.stop()

    def debug_reader(self, watched: Sequence[WatchedVariable]) -> LatchReader:
        return LatchReader(self, watched)

    async def upload(self, package: bytes) -> BuildResult:
        if "NO BUILD" in self.source:
            raise RuntimeBuildError("The build failed.", refusal="use of 'this' in S0:\x1b[0m")
        if "FULL DISK" in self.source:
            raise RuntimeBuildError("The build failed.", logs=["No space left on device"])
        with zipfile.ZipFile(io.BytesIO(package)) as archive:
            devices = json.loads(archive.read("conf/modbus_master.json"))
        self.port = devices[0]["config"]["port"]
        return BuildResult(duration_ms=1, logs=[], runtime_version="v4.4.1", runtime_image="x")

    async def start(self) -> None:
        self.state = RuntimeState.RUNNING
        if self.poll:
            self._task = asyncio.create_task(self._scan())

    async def stop(self) -> None:
        self.state = RuntimeState.STOPPED
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    async def status(self) -> RuntimeStatus:
        return RuntimeStatus(state=self.state, switch_position=None, raw="")

    async def wait_for_state(self, state: RuntimeState, timeout_seconds: float = 10.0) -> None:
        assert self.state is state

    async def _scan(self) -> None:
        assert self.port is not None
        client = AsyncModbusTcpClient("127.0.0.1", port=self.port)
        await client.connect()
        running = False
        try:
            while True:
                bits = (await client.read_discrete_inputs(0, count=4)).bits
                start, stop, estop = bits[0], bits[1], bits[2]
                running = (start or running) and not stop and not estop and not self.bad
                self.running = running
                await client.write_coils(0, [running, False])
                await asyncio.sleep(0.02)
        finally:
            client.close()


class _Pipe:
    """A binary stream the driver's ``Writer`` writes to, feeding the worker's reader."""

    def __init__(self, reader: asyncio.StreamReader) -> None:
        self._reader = reader

    def write(self, data: bytes) -> int:
        self._reader.feed_data(data)
        return len(data)

    def flush(self) -> None:
        return None


class InProcessSandbox:
    runtime_url = "https://127.0.0.1:8443"
    password = "p" * 24
    tls = runs.RunTls(cert_pem="-----BEGIN CERTIFICATE-----", key_pem="unused")

    def __init__(self, runtime: Callable[[Job], Any]) -> None:
        self.stdin = asyncio.StreamReader(limit=MAX_INBOUND_LINE + 1)
        self.stdout = asyncio.StreamReader(limit=MAX_OUTBOUND_LINE + 2)
        writer = Writer(cast(BinaryIO, _Pipe(self.stdout)))
        self.task = asyncio.create_task(
            serve(self.stdin, writer, lambda job, w: run_job(job, w, runtime_factory=runtime))
        )
        self.task.add_done_callback(lambda _: self.stdout.feed_eof())
        self.torn_down = False

    async def send(self, line: bytes) -> None:
        self.stdin.feed_data(line)

    async def read_line(self) -> bytes:
        return await self.stdout.readline()


@dataclass
class InProcessSandboxes:
    poll: bool = True
    #: How the debug interface behaves: well, "broken" or "lies" (values of a wrong type).
    debug: str = ""
    started: list[InProcessSandbox] = field(default_factory=list[InProcessSandbox])

    async def start(self, run_id: uuid.UUID, *, attempt: int, worker_id: str) -> InProcessSandbox:
        sandbox = InProcessSandbox(lambda job: LatchRuntime(job, poll=self.poll, debug=self.debug))
        self.started.append(sandbox)
        return sandbox

    async def teardown(self, pair: Any) -> None:
        sandbox = cast(InProcessSandbox, pair)
        sandbox.torn_down = True
        sandbox.stdin.feed_eof()
        sandbox.task.cancel()
        with contextlib.suppress(BaseException):
            await sandbox.task


@dataclass
class Recorder:
    """The run queue's job context: records run ids instead of executing them."""

    run_ids: list[uuid.UUID] = field(default_factory=list[uuid.UUID])

    async def execute(self, run_id: uuid.UUID) -> None:
        self.run_ids.append(run_id)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@dataclass
class RunsHarness[S]:
    harness: Harness
    executor: runs.RunExecutor
    sandboxes: S
    recorder: Recorder

    @property
    def main(self) -> TestClient:
        return self.harness.main

    @property
    def portal(self) -> BlockingPortal:
        portal = self.main.portal
        assert portal is not None, "the test client is not running"
        return portal

    def execute(self, run_id: str | uuid.UUID) -> None:
        """Run the executor for a run, as the run worker would, in the app's event loop."""
        self.portal.call(self.executor.execute, uuid.UUID(str(run_id)))

    def start_execute(self, run_id: str | uuid.UUID) -> Any:
        """Start executing in the background; returns a future for ``wait``."""
        return self.portal.start_task_soon(self.executor.execute, uuid.UUID(str(run_id)))

    def wait_for(
        self,
        client: TestClient,
        run_id: str,
        predicate: Callable[[dict[str, Any]], bool],
        timeout: float = 30,
    ) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while True:
            run: dict[str, Any] = client.get(f"/v1/runs/{run_id}").json()
            if predicate(run):
                return run
            if time.monotonic() > deadline:
                raise AssertionError(f"timed out waiting; run is {run}")
            time.sleep(0.1)

    # --- conveniences -----------------------------------------------------------------------

    def project(self, client: TestClient, name: str = "Motor") -> str:
        response = client.post("/v1/projects", json={"name": name})
        assert response.status_code == 201, response.text
        return str(response.json()["id"])

    def program(self, client: TestClient, project_id: str, source: str = GOOD) -> dict[str, Any]:
        response = client.post(f"/v1/projects/{project_id}/programs", json={"source": source})
        assert response.status_code in (200, 201), response.text
        body: dict[str, Any] = response.json()
        return body

    def create(self, client: TestClient, program_id: str, **extra: Any) -> dict[str, Any]:
        body = {"program_id": program_id, "plant_id": "motor-start-stop", **extra}
        response = client.post("/v1/runs", json=body)
        assert response.status_code == 202, response.text
        run: dict[str, Any] = response.json()
        return run

    def new_run(self, client: TestClient, source: str = GOOD) -> dict[str, Any]:
        project_id = self.project(client)
        program = self.program(client, project_id, source)
        return self.create(client, program["id"])


@dataclass
class Runs(RunsHarness[InProcessSandboxes]):
    """The harness with the sandbox driver in-process."""


@contextmanager
def open_runs(db: Engine, settings: Settings) -> Generator[Runs]:
    """The runs harness with the sandbox driver in-process and a fake compiler."""
    sandboxes = InProcessSandboxes()
    config = runs.ExecutorConfig(
        worker_id="test-worker",
        worker_version="0.1.0",
        runtime_image="ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:" + "0" * 64,
        sandbox_image="aiplc/sandbox:0.8.0",
        heartbeat_seconds=0.5,
        cancel_poll_seconds=0.2,
        modbus_port=free_port(),
    )
    with build_runs(db, settings, sandboxes, config, lambda _: fake_compile) as opened:
        yield Runs(**vars(opened))


@contextmanager
def build_runs[S: runs.SandboxStarter](
    db: Engine,
    settings: Settings,
    sandboxes: S,
    config: runs.ExecutorConfig,
    compiler: Callable[[Any], runs.Compile],
    *,
    sandbox_image_ref: Callable[[], Awaitable[str]] | None = None,
) -> Generator[RunsHarness[S]]:
    """The real app and executor around ``sandboxes``; ``compiler`` picks the compile step
    from the app's modules."""
    queue = create_memory_queue(await_inplace=True)
    run_queue = create_memory_queue(await_inplace=True)
    register_jobs(queue, run_queue, settings=settings)
    app = create_app(settings, queue=queue, run_queue=run_queue)
    mail = MemoryMailSender()
    kernel = app.state.kernel
    modules = app.state.modules
    queue.set_context(EmailJobContext(kernel.session_factory, kernel.box, mail))
    recorder = Recorder()
    run_queue.set_context(runs.RunJobContext(executor=recorder))
    executor = runs.RunExecutor(
        session_factory=kernel.session_factory,
        redis=kernel.redis,
        runs=modules.runs.runs,
        programs=modules.runs.programs,
        traces=modules.runs.traces,
        internals=modules.runs.internals,
        plants=modules.plants.registry,
        compile_program=compiler(modules),
        sandboxes=sandboxes,
        config=config,
        sandbox_image_ref=sandbox_image_ref,
    )
    with TestClient(app, base_url=BASE_URL, headers={"Origin": ORIGIN}) as main:
        harness = Harness(app=app, main=main, mail=mail, queue=queue, db=db, settings=settings)
        yield RunsHarness(harness, executor, sandboxes, recorder)
        for client in harness._browsers:  # pyright: ignore[reportPrivateUsage]
            client.close()


@pytest.fixture
def plants_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    directory = tmp_path / "plants"
    write_short_plant(directory)
    monkeypatch.setenv(PLANTS_DIR_ENV, str(directory))
    return directory


@pytest.fixture
def runs_harness(db: Engine, database_url: str, redis_url: str, plants_dir: Path) -> Iterator[Runs]:
    with open_runs(db, make_settings(database_url, redis_url)) as opened:
        yield opened
