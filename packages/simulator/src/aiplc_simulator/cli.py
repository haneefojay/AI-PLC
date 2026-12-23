"""``aiplc-sim``: run programs against plants and maintain the reference traces.

Needs the compiler image and the runtime (``make compiler-image``, ``make plc-up``) and the
runtime credentials in ``.env``. The command's entry point is ``aiplc_core.modules.plants.cli``,
which reads that configuration and passes it here as a :class:`ReferenceToolchain`.

    aiplc-sim run --plant tank-fill-drain --program golden.st --scenario normal
    aiplc-sim check-reference              # golden passes and matches the committed traces
    aiplc-sim regen-reference              # rewrite the committed traces from the golden runs
    aiplc-sim check-known-bad              # every known-bad program fails as it should
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from collections.abc import Callable
from pathlib import Path

from aiplc_plc.errors import PlcError
from aiplc_simulator.errors import SimulatorError
from aiplc_simulator.loader import Plant, PlantDefinitionError
from aiplc_simulator.reference import (
    ReferenceToolchain,
    SuiteResult,
    open_scenario_runner,
    run_golden,
    run_known_bad,
    write_trace,
)
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.runner import RunnerConfig
from aiplc_simulator.trace import Trace


def _print_trace(trace: Trace) -> None:
    print(f"{trace.plant.id} / {trace.scenario}: {trace.outcome.upper()}")
    for result in trace.assertions:
        mark = "pass" if result.status == "passed" else "FAIL"
        print(f"  [{mark}] {result.id:<16} {result.expression}")
        for failure in result.failures[:3]:
            print(f"         {failure.start_ms}-{failure.end_ms} ms: {failure.message}")
    stats = trace.stats
    print(f"  modbus requests {stats.modbus_requests}, late steps {stats.late_steps}")


def _print_suite(results: list[SuiteResult]) -> bool:
    for result in results:
        mark = "ok  " if result.ok else "FAIL"
        print(f"[{mark}] {result.plant} / {result.scenario} / {result.program} → {result.expected}")
        for problem in result.problems:
            print(f"       {problem}")
    return all(result.ok for result in results)


def _selected(registry: PlantRegistry, plant_id: str | None) -> list[Plant]:
    if plant_id:
        plants = [registry.get(plant_id)]
    else:  # a plant with real process times takes over an hour, so it runs only when named
        plants = [plant for plant in registry.plants() if not plant.rig_times]
    return [plant for plant in plants if plant.spec.reference is not None]


async def _main(args: argparse.Namespace, toolchain: Callable[[], ReferenceToolchain]) -> int:
    registry = PlantRegistry(args.plants_dir)
    config = RunnerConfig(plant_host=args.plant_host, bind_host=args.bind_host)
    async with open_scenario_runner(toolchain(), config) as runner:
        if args.command == "run":
            plant = registry.get(args.plant)
            source = await asyncio.to_thread(Path(args.program).read_text, encoding="utf-8")
            program = await runner.compile(source)
            trace = await runner.run(plant, program, args.scenario, seed=args.seed)
            if args.out:
                write_trace(trace, Path(args.out))
            _print_trace(trace)
            return 0 if trace.outcome == "passed" else 1
        ok = True
        for plant in _selected(registry, args.plant):
            if args.command == "check-known-bad":
                results = await run_known_bad(runner, plant)
            else:
                regenerate = args.command == "regen-reference"
                results = await run_golden(runner, plant, compare=not regenerate, write=regenerate)
            ok = _print_suite(results) and ok
        return 0 if ok else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="aiplc-sim", description="Run programs against plants and maintain reference traces."
    )
    parser.add_argument("--plants-dir", type=Path, default=None, help="default: plants/")
    parser.add_argument(
        "--plant-host",
        default="host.docker.internal",
        help="how the runtime container reaches this process",
    )
    parser.add_argument("--bind-host", default="0.0.0.0", help="where the plant listens")  # noqa: S104
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="run one program in one scenario")
    run.add_argument("--plant", required=True)
    run.add_argument("--program", required=True, help="path to a .st file")
    run.add_argument("--scenario", required=True)
    run.add_argument("--seed", type=int, default=0)
    run.add_argument("--out", help="write the trace (trace.v1 JSON) here")
    for name, text in (
        ("check-reference", "golden programs pass and match the committed reference traces"),
        ("regen-reference", "rewrite the committed reference traces from golden runs"),
        ("check-known-bad", "every known-bad program fails with its named assertion"),
    ):
        command = commands.add_parser(name, help=text)
        command.add_argument(
            "--plant", default=None, help="one plant (default: all but the long ones)"
        )
    return parser


def main(argv: list[str] | None, *, toolchain: Callable[[], ReferenceToolchain]) -> int:
    """Run the command. ``toolchain`` is called once the plants are loaded, as the run starts."""
    args = build_parser().parse_args(argv)
    try:
        return asyncio.run(_main(args, toolchain))
    except (PlcError, SimulatorError, PlantDefinitionError, RuntimeError, OSError) as error:
        print(f"aiplc-sim: {error}", file=sys.stderr)
        return 2
