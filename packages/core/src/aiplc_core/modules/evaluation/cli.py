"""The ``aiplc-benchmark`` command (docs/specs/benchmark.md section 6).

Runs need the database, Redis and a run worker (``make run-worker``) with the same settings.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import get_settings
from aiplc_core.modules import build_modules, register_jobs
from aiplc_core.modules.evaluation.report import to_csv
from aiplc_core.modules.evaluation.schemas import Rate, Summary
from aiplc_core.modules.evaluation.service import (
    BenchmarkRefusedError,
    BenchmarkService,
    BenchmarkStoppedError,
)
from aiplc_core.modules.evaluation.tasks import TaskError, TaskSet


def say(line: str) -> None:
    print(line, flush=True)


def show_tasks(*, lock: bool, freeze: bool) -> int:
    tasks = TaskSet()
    if lock or freeze:
        written = tasks.write_lock(freeze_on=datetime.now(UTC).date() if freeze else None)
        say(f"{tasks.version}: locked as {written.sha256}")
    for task in tasks.tasks:
        say(f"{task.level}  {task.plant:18} {task.id:26} {task.title}")
    problems = tasks.changes()
    frozen = tasks.lock.frozen_on if tasks.lock else None
    state = "; ".join(problems) or (f"frozen on {frozen}" if frozen else "locked, not frozen")
    say(f"{tasks.version}: {len(tasks.tasks)} tasks, {state}")
    return 1 if problems else 0


def _rate(rate: Rate) -> str:
    share = "no data" if rate.rate is None else f"{rate.rate:.0%}"
    return f"{share} ({rate.passed}/{rate.total})"


def print_summary(summary: Summary) -> None:
    say(
        f"{summary.model.provider} {summary.model.model}, tasks {summary.task_set.version},"
        f" {summary.repeats} repeat(s): {summary.scored} of {summary.planned} scored"
        + (", descriptive only" if summary.descriptive_only else "")
    )
    for stage in summary.stages:
        say(
            f"  {stage.stage:16} held out {_rate(stage.held_out):16}"
            f" visible {_rate(stage.visible):16} compiled {_rate(stage.compiled)}"
        )
    for dropped in summary.dropped:
        say(f"  dropped {dropped.task}#{dropped.repeat}: {dropped.reason}")
    say(f"  cost ${summary.effort.total_cost_usd:.4f}")
    if summary.not_publishable:
        say("  NOT PUBLISHABLE: " + " ".join(summary.not_publishable))


def write_files(summary: Summary, folder: Path) -> list[Path]:
    folder.mkdir(parents=True, exist_ok=True)
    texts = {"json": summary.model_dump_json(indent=2) + "\n", "csv": to_csv(summary)}
    paths: list[Path] = []
    for suffix, text in texts.items():
        paths.append(folder / f"benchmark-{summary.benchmark_id}.{suffix}")
        paths[-1].write_text(text, encoding="utf-8")
    return paths


async def _with_service(work: Callable[[BenchmarkService], Awaitable[None]]) -> None:
    settings = get_settings()
    kernel = build_kernel(settings)
    register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
    modules = build_modules(kernel)
    await kernel.startup()
    try:
        await work(modules.evaluation)
    finally:
        await kernel.shutdown()


async def _execute(
    service: BenchmarkService, benchmark_id: uuid.UUID, max_usd: float | None
) -> None:
    say(f"benchmark {benchmark_id}")
    await service.run(benchmark_id, max_usd=max_usd, say=say)
    async with service.session() as db:
        print_summary(await service.summarize(db, benchmark_id))


def _command(args: argparse.Namespace) -> Callable[[BenchmarkService], Awaitable[None]]:
    async def run(service: BenchmarkService) -> None:
        found = await service.start(repeats=args.repeats, max_usd=args.max_usd, seed=args.seed)
        await _execute(service, found, None)

    async def resume(service: BenchmarkService) -> None:
        await _execute(service, args.id, args.max_usd)

    async def listing(service: BenchmarkService) -> None:
        async with service.session() as db:
            for row in await service.list(db):
                model = f"{row.pins['provider']} {row.pins['model']}"
                note = f" ({row.stopped})" if row.stopped else ""
                say(f"{row.id}  {row.created_at:%Y-%m-%d}  {row.status:12} {model}{note}")

    async def show(service: BenchmarkService) -> None:
        async with service.session() as db:
            print_summary(await service.summarize(db, args.id))

    async def export(service: BenchmarkService) -> None:
        async with service.session() as db:
            summary = await service.summarize(db, args.id)
        for path in write_files(summary, Path(args.out)):
            say(f"wrote {path}")
        if summary.not_publishable:
            say("NOT PUBLISHABLE: " + " ".join(summary.not_publishable))

    async def publish(service: BenchmarkService) -> None:
        async with service.session() as db:
            say(f"published as {await service.publish(db, args.id)}")

    return {
        "run": run,
        "resume": resume,
        "list": listing,
        "show": show,
        "export": export,
        "publish": publish,
    }[args.command]


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(prog="aiplc-benchmark", description=__doc__)
    commands = top.add_subparsers(dest="command", required=True)
    tasks = commands.add_parser("tasks", help="list the tasks and check their lock")
    tasks.add_argument("--lock", action="store_true", help="write the lock of an unfrozen set")
    tasks.add_argument("--freeze", action="store_true", help="lock it for good, before a paid run")
    run = commands.add_parser("run", help="start a benchmark")
    run.add_argument("--repeats", type=int, default=1)
    run.add_argument("--seed", type=int, default=1)
    resume = commands.add_parser("resume", help="go on with an interrupted benchmark")
    for command in (run, resume):
        command.add_argument("--max-usd", type=float, help="the approved spending limit")
    commands.add_parser("list", help="every benchmark in this database")
    show = commands.add_parser("show", help="print the results so far")
    export = commands.add_parser("export", help="write the results as JSON and CSV")
    export.add_argument("--out", default="var")
    publish = commands.add_parser("publish", help="make the summary visible in the product")
    for command in (resume, show, export, publish):
        command.add_argument("id", type=uuid.UUID)
    return top


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    try:
        if args.command == "tasks":
            return show_tasks(lock=args.lock, freeze=args.freeze)
        asyncio.run(_with_service(_command(args)))
    except BenchmarkRefusedError as reason:
        print(f"refused: {reason}", file=sys.stderr)
        return 2
    except BenchmarkStoppedError as reason:
        print(f"stopped: {reason}", file=sys.stderr)
        return 3
    except TaskError as reason:
        print(f"task error: {reason}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("stopped by the operator; resume to go on", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
