"""Run a compiled program against a plant scenario on the real PLC runtime.

:class:`ScenarioRunner` is the library entry point B4's worker calls: it compiles (or takes a
prepared program), serves the plant over Modbus, uploads and starts the program, steps the plant
in real time through the scenario, stops the runtime and returns the judged ``trace.v1``.

A run that cannot be judged honestly (the program did not compile, the runtime failed, the PLC
never polled the plant) raises instead of returning a trace: it never produces a pass.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

import structlog

from aiplc_plc.compiler import CompiledProgram, CompilerService
from aiplc_plc.packaging import ProgramPackager
from aiplc_plc.runtime import BuildResult, RuntimeState, RuntimeStatus
from aiplc_simulator.engine import IoValue, SimulationEngine, image_for
from aiplc_simulator.errors import PlantNotPolledError, ProgramDoesNotCompileError
from aiplc_simulator.evaluation import build_trace
from aiplc_simulator.link import READ_FUNCTION_CODES, WRITE_FUNCTION_CODES, plant_device
from aiplc_simulator.loader import Plant
from aiplc_simulator.modbus_slave import ModbusSlaveServer
from aiplc_simulator.trace import RuntimeIdentity, ToolIdentity, Trace

log: structlog.stdlib.BoundLogger = structlog.get_logger("aiplc.simulator.runner")


class ScenarioRuntime(Protocol):
    """The parts of a runtime adapter the runner uses (``OpenPlcV4Adapter`` provides them)."""

    async def upload(self, package: bytes) -> BuildResult: ...

    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    async def status(self) -> RuntimeStatus: ...

    async def wait_for_state(self, state: RuntimeState, timeout_seconds: float = 10.0) -> None: ...


@dataclass(frozen=True)
class PreparedProgram:
    """A program that compiled for the runtime, with what provenance needs."""

    source: str
    compiled: CompiledProgram
    sha256: str
    compiler: ToolIdentity


@dataclass(frozen=True)
class RunnerConfig:
    """Where the plant listens and how the runtime reaches it.

    In B2 the runtime runs in Docker and the plant in this process, so the runtime connects to
    ``host.docker.internal`` and the plant listens on every interface. In a B4 run sandbox
    (ADR-0016) the driver and the runtime share one network namespace with loopback only, so
    the plant listens on ``127.0.0.1`` at a fixed port.
    """

    plant_host: str = "host.docker.internal"
    bind_host: str = "0.0.0.0"  # noqa: S104 - see the class docstring
    #: 0 picks a free port per scenario. The sandbox driver uses a fixed loopback port.
    plant_port: int = 0


#: Called after every simulation step with the step index and that step's sample (live views).
SampleObserver = Callable[[int, Mapping[str, IoValue | float]], None]


def program_sha256(source: str) -> str:
    return hashlib.sha256(source.encode("utf-8")).hexdigest()


class ScenarioRunner:
    def __init__(
        self,
        compiler: CompilerService,
        runtime: ScenarioRuntime,
        config: RunnerConfig | None = None,
    ) -> None:
        self._compiler = compiler
        self._runtime = runtime
        self._config = config or RunnerConfig()

    def prepare(self, source: str) -> PreparedProgram:
        """Compile ``source`` for the runtime. Raises when it does not compile."""
        result = self._compiler.compile_for_runtime(source)
        if not isinstance(result, CompiledProgram):
            raise ProgramDoesNotCompileError(result.diagnostics)
        identity = result.result.compiler
        return PreparedProgram(
            source=source,
            compiled=result,
            sha256=program_sha256(source),
            compiler=ToolIdentity(name=identity.name, version=identity.version),
        )

    async def compile(self, source: str) -> PreparedProgram:
        """:meth:`prepare` without blocking the event loop (compiling runs a container)."""
        return await asyncio.to_thread(self.prepare, source)

    async def run(
        self,
        plant: Plant,
        program: PreparedProgram,
        scenario_id: str,
        *,
        seed: int = 0,
        on_sample: SampleObserver | None = None,
    ) -> Trace:
        """Run one scenario in real time and return its judged trace.

        The runtime is reset first: stopped if running, the package uploaded again (a fresh
        build and library load, so every variable starts from its initial value), then started.
        """
        image = image_for(plant)
        engine = SimulationEngine(plant, scenario_id, image, seed=seed)
        engine.prime()
        step_s = engine.step_ms / 1000
        startup_index = round(plant.spec.timing.startup_s * 1000 / engine.step_ms)
        first = engine.first_action_index
        check_index = min(first, startup_index) if first is not None else startup_index

        async with ModbusSlaveServer(
            image, host=self._config.bind_host, port=self._config.plant_port
        ) as server:
            device = plant_device(plant, host=self._config.plant_host, port=server.port)
            package = ProgramPackager().package(program.compiled, [device])
            if (await self._runtime.status()).state is RuntimeState.RUNNING:
                await self._runtime.stop()
                await self._runtime.wait_for_state(RuntimeState.STOPPED)
            build = await self._runtime.upload(package)
            log.info(
                "scenario_started", plant=plant.id, scenario=scenario_id, program=program.sha256
            )

            loop = asyncio.get_running_loop()
            late_steps = 0
            t0 = loop.time()
            starter = asyncio.create_task(self._runtime.start())
            try:
                while not engine.done:
                    target = t0 + engine.index * step_s
                    delay = target - loop.time()
                    if delay > 0:
                        await asyncio.sleep(delay)
                    if loop.time() - target > step_s / 2:
                        late_steps += 1
                    if engine.index == check_index:
                        await self._check_polled(server, starter)
                    engine.step()
                    if on_sample is not None:
                        on_sample(engine.index - 1, engine.last_sample())
                await starter
            finally:
                if not starter.done():
                    starter.cancel()
                with contextlib.suppress(Exception):
                    await self._runtime.stop()

        trace = build_trace(
            engine,
            program_sha256=program.sha256,
            compiler=program.compiler,
            runtime=RuntimeIdentity(version=build.runtime_version, image=build.runtime_image),
            modbus_requests=server.requests_served,
            late_steps=late_steps,
        )
        log.info(
            "scenario_finished",
            plant=plant.id,
            scenario=scenario_id,
            outcome=trace.outcome,
            late_steps=late_steps,
            modbus_requests=server.requests_served,
        )
        return trace

    @staticmethod
    async def _check_polled(server: ModbusSlaveServer, starter: asyncio.Task[None]) -> None:
        if starter.done():
            starter.result()  # re-raise a failed start
        served = server.served_by_function
        reads = sum(served[code] for code in READ_FUNCTION_CODES)
        writes = sum(served[code] for code in WRITE_FUNCTION_CODES)
        if reads == 0 or writes == 0:
            raise PlantNotPolledError(
                "The PLC did not read and write the plant before the scenario began."
            )
