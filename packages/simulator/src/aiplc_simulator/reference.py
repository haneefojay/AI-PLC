"""Reference-plant suites: golden runs, known-bad runs and committed reference traces.

Shared by the CLI (``aiplc-sim``) and the integration tests, so CI checks exactly what a developer
regenerates.
"""

from __future__ import annotations

import asyncio
import gzip
import json
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

from aiplc_plc.compiler import CompilerService
from aiplc_plc.runtime import OpenPlcV4Adapter, tls_verification
from aiplc_plc.sandbox import DockerContainerRunner
from aiplc_simulator.compare import (
    RIG_TIME_TOLERANCE_STEPS,
    TOLERANCE_STEPS,
    compare_traces,
)
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import Reference
from aiplc_simulator.registry import read_reference_trace, reference_trace_path
from aiplc_simulator.runner import RunnerConfig, ScenarioRunner
from aiplc_simulator.trace import Trace


@dataclass(frozen=True)
class ReferenceToolchain:
    """Where reference runs compile and run programs: the compiler image and the PLC runtime.

    The application builds this from its configuration; the simulator reads no settings itself.
    """

    docker_binary: str
    compiler_image: str
    compile_timeout_seconds: float
    compile_test_timeout_seconds: float
    runtime_url: str
    runtime_username: str
    runtime_password: str
    runtime_image: str
    runtime_ca_file: Path | None
    runtime_tls_verify: bool


@asynccontextmanager
async def open_scenario_runner(
    toolchain: ReferenceToolchain, config: RunnerConfig | None = None
) -> AsyncGenerator[ScenarioRunner]:
    """A runner wired to the given compiler image and runtime."""
    compiler = CompilerService(
        DockerContainerRunner(toolchain.docker_binary),
        image=toolchain.compiler_image,
        timeout_seconds=toolchain.compile_timeout_seconds,
        test_timeout_seconds=toolchain.compile_test_timeout_seconds,
    )
    adapter = OpenPlcV4Adapter(
        toolchain.runtime_url,
        username=toolchain.runtime_username,
        password=toolchain.runtime_password,
        image=toolchain.runtime_image,
        verify=tls_verification(toolchain.runtime_ca_file, verify=toolchain.runtime_tls_verify),
    )
    async with adapter:
        yield ScenarioRunner(compiler, adapter, config)


def _reference(plant: Plant) -> Reference:
    if plant.spec.reference is None or plant.directory is None:
        raise ValueError(f"{plant.id} is not a reference plant")
    return plant.spec.reference


async def read_program(plant: Plant, name: str) -> str:
    if plant.directory is None:
        raise ValueError(f"{plant.id} has no directory")
    return await asyncio.to_thread((plant.directory / name).read_text, encoding="utf-8")


def write_trace(trace: Trace, path: Path) -> None:
    """Write a trace as compact JSON (reference traces are compared, not read as text)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    document = trace.model_dump(mode="json")
    data = (json.dumps(document, separators=(",", ":")) + "\n").encode("utf-8")
    path.write_bytes(gzip.compress(data, 9, mtime=0) if path.suffix == ".gz" else data)


@dataclass(frozen=True)
class SuiteResult:
    """The result of one program in one scenario, with what was expected of it."""

    plant: str
    scenario: str
    program: str
    expected: str  # "passed", or the id of the assertion that must fail
    trace: Trace
    problems: tuple[str, ...]

    @property
    def ok(self) -> bool:
        return not self.problems


async def run_golden(
    runner: ScenarioRunner, plant: Plant, *, compare: bool, write: bool = False
) -> list[SuiteResult]:
    """Run the golden program on every scenario; it must pass every assertion.

    With ``compare``, each trace must also be equivalent to the committed reference trace. With
    ``write``, the new traces replace the committed ones.
    """
    golden = _reference(plant).golden
    program = await runner.compile(await read_program(plant, golden))
    results: list[SuiteResult] = []
    for scenario in plant.spec.scenarios:
        trace = await runner.run(plant, program, scenario.id)
        problems = [
            f"{result.id} failed: {result.failures[0].message if result.failures else ''}"
            for result in trace.assertions
            if result.status != "passed"
        ]
        path = reference_trace_path(plant, scenario.id)
        if compare:
            if path.is_file():
                committed = read_reference_trace(path)
                tolerance = RIG_TIME_TOLERANCE_STEPS if plant.rig_times else TOLERANCE_STEPS
                problems += compare_traces(committed, trace, tolerance_steps=tolerance)
            else:
                problems.append(f"no committed reference trace at {path}")
        if write and not problems:
            write_trace(trace, path)
        results.append(SuiteResult(plant.id, scenario.id, golden, "passed", trace, tuple(problems)))
    return results


async def run_known_bad(runner: ScenarioRunner, plant: Plant) -> list[SuiteResult]:
    """Run every known-bad program in its scenario; each must fail with its named assertion."""
    results: list[SuiteResult] = []
    for entry in _reference(plant).known_bad:
        program = await runner.compile(await read_program(plant, entry.file))
        trace = await runner.run(plant, program, entry.scenario)
        named = trace.result(entry.fails)
        problems = [] if named.status == "failed" else [f"{entry.fails} passed but must fail"]
        if trace.outcome != "failed":
            problems.append("the run passed")
        results.append(
            SuiteResult(plant.id, entry.scenario, entry.file, entry.fails, trace, tuple(problems))
        )
    return results
