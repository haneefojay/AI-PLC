"""Run a benchmark and publish its summary (docs/specs/benchmark.md).

``BenchmarkService`` drives the product: it creates runs that the ordinary run worker executes and
judges, and asks the model for the plain baseline. Everything it learns is stored before the next
step, so an interrupted benchmark goes on where it stopped and no answer is ever drawn twice.
"""

from __future__ import annotations

import asyncio
import hashlib
import math
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_agent import engine
from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.errors import ConflictError, NotFoundError
from aiplc_core.kernel.ids import uuid7
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.agent import (
    AgentConfig,
    AgentHistory,
    AgentService,
    RoundRecord,
    TaskScript,
    provider_key,
)
from aiplc_core.modules.evaluation import workspace
from aiplc_core.modules.evaluation.analysis import compare
from aiplc_core.modules.evaluation.models import (
    BenchmarkResult,
    BenchmarkRun,
    BenchmarkStatus,
    BenchmarkSummary,
    BenchmarkTask,
    RepeatStatus,
)
from aiplc_core.modules.evaluation.report import build_summary
from aiplc_core.modules.evaluation.schemas import ConfigurationComparison, Environment, Summary
from aiplc_core.modules.evaluation.scoring import Judgement, Stage, outcome
from aiplc_core.modules.evaluation.tasks import CURRENT_SET, Task, TaskSet
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs import AgentStopError, ProgramOrigin, Run, RunsModule, RunStatus
from aiplc_core.modules.usage import spent_on_benchmark
from aiplc_ladder import LadderModel, compile_ladder

log = get_logger("aiplc.evaluation")

#: One benchmark process at a time (a Postgres advisory lock held by its connection).
LOCK_KEY = 0x7A6F_7262
#: More than any request of a task: the prompt, the tool and a repair with its evidence, in bytes.
LARGEST_REQUEST = 64_000
SANDBOX_ATTEMPTS = 3
#: After this many dropped repeats in a row something is wrong with the machine: stop spending.
MAX_DROPS_IN_A_ROW = 2
#: Answers that count as a first answer: from here on the repeat is never started again.
ANSWERED = frozenset({"accepted", "refused", "unusable"})

Say = Callable[[str], None]
Wait = Callable[[uuid.UUID], Awaitable[None]]


class BenchmarkRefusedError(Exception):
    """The benchmark may not start, go on or be published; the message says why."""


class BenchmarkStoppedError(Exception):
    """It stopped before the end and can be resumed; the message says why."""


class _DroppedError(Exception):
    """A fault that is not the model's stayed after the retries."""


class _VersionsChangedError(Exception):
    """A run was judged by another compiler, runtime or simulator than the ones before it."""


CHANGED_VERSIONS = (
    "The compiler, runtime or simulator changed since this benchmark started. Its results cannot"
    " be mixed: go back to those versions and resume, or start a new one."
)
#: What has to be the same for every judged run (the summary's ``environment``).
VERSIONS = frozenset(Environment.model_fields)
#: Ends of an agent run whose rounds are scored.
SCORED_ENDS = frozenset({RunStatus.PASSED, RunStatus.FAILED, RunStatus.TIMED_OUT})


@dataclass(frozen=True)
class _Work:
    """One repeat of one task, and what it runs with."""

    benchmark_id: uuid.UUID
    result_id: uuid.UUID
    task: Task
    config: AgentConfig
    seed: int
    place: workspace.Workspace


def _scenarios(task: Task, part: str) -> list[tuple[str, bool]]:
    plant = task.visible if part == "visible" else task.held_out
    return [(s.id, bool(s.faults)) for s in plant.spec.scenarios]


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def pins_of(config: AgentConfig) -> dict[str, Any]:
    """What a benchmark keeps to its end: the model settings and exactly these prompts."""
    return {
        **config.model_dump(mode="json", exclude={"spending_limit_usd_micros"}),
        "prompt_sha256": _sha(engine.system_prompt(config.prompt_version)),
        "st_prompt_version": engine.ST_PROMPT_VERSION,
        "st_prompt_sha256": _sha(engine.st_prompt(engine.ST_PROMPT_VERSION)),
    }


def worst_repeat(config: AgentConfig) -> int:
    """The most one repeat may cost, in millionths of USD: every round, every correction and the
    baseline, each asked once with the largest request and the longest answer. Attempts that time
    out are not in it: how many there will be is not known."""
    call = (LARGEST_REQUEST + 4096) * config.input_usd_per_million
    call += config.max_output_tokens * config.output_usd_per_million
    return math.ceil(call) * (config.round_cap + config.ladder_retries + 1)


def _spending_limit(amount: float) -> int:
    """Never round the approved amount up. Limits are stored in a signed bigint."""
    if math.isfinite(amount):
        limit = int(Decimal(str(amount)) * 1_000_000)
        if 0 < limit < 2**63:
            return limit
    raise BenchmarkRefusedError("Give a positive spending limit in USD (at least 0.000001).")


class SweepModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    model: str = Field(min_length=1, max_length=128)
    input_usd_per_million: Decimal = Field(gt=0)
    output_usd_per_million: Decimal = Field(gt=0)


class SweepConfig(BaseModel):
    """One leading model per provider. A test sweep never sends a request."""

    model_config = ConfigDict(extra="forbid")
    anthropic: SweepModel
    openai: SweepModel
    scripted: bool = False


class BenchmarkService:
    def __init__(
        self,
        kernel: Kernel,
        projects: ProjectService,
        runs: RunsModule,
        agent: AgentService,
        *,
        tasks: TaskSet | None = None,
    ) -> None:
        self._kernel = kernel
        self._projects = projects
        self._runs = runs
        self._agent = agent
        self.tasks = tasks or TaskSet(CURRENT_SET)
        self.poll_seconds = 2.0
        self.queue_patience_seconds = 900.0
        agent.task_script = self._script

    def session(self) -> AsyncSession:
        return self._kernel.session_factory()

    # --- the scripted model ---------------------------------------------------------------

    def _script(self, plant_id: str) -> TaskScript | None:
        """The failing program first and the passing one after feedback; the ST baseline gets the
        passing program on the simple tasks only. Development and CI: never published."""
        if not self.tasks.contains(plant_id):
            return None
        task = self.tasks.get(plant_id)

        def answer(model: LadderModel, about: str) -> dict[str, Any]:
            written = model.model_dump(mode="json", include={"variables", "times", "rungs"})
            return {**written, "explanation": about}

        plain = task.passing if task.level == 1 else task.failing
        return TaskScript(
            first=answer(task.failing, "Scripted first answer."),
            repaired=answer(task.passing, "Scripted repair."),
            source=compile_ladder(plain).source,
        )

    # --- start and resume -----------------------------------------------------------------

    @asynccontextmanager
    async def exclusively(self) -> AsyncGenerator[None]:
        async with self._kernel.engine.connect() as connection:
            got = await connection.scalar(
                text("SELECT pg_try_advisory_lock(:key)"), {"key": LOCK_KEY}
            )
            if not got:
                raise BenchmarkRefusedError("Another benchmark is running.")
            try:
                yield
            finally:
                await connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": LOCK_KEY})

    async def start(
        self, *, repeats: int = 1, max_usd: float | None = None, seed: int = 1
    ) -> uuid.UUID:
        """Create a benchmark with every repeat open. Nothing is asked or run yet."""
        return await self._create([self._agent.config()], repeats, max_usd, seed)

    async def start_sweep(
        self, spec: SweepConfig, *, max_usd: float, repeats: int = 3, seed: int = 1
    ) -> uuid.UUID:
        base = self._agent.config()
        if repeats < 3:
            raise BenchmarkRefusedError("A sweep needs at least three repeats.")
        if spec.scripted != base.scripted:
            raise BenchmarkRefusedError("The sweep and worker must agree on scripted mode.")
        configs: list[AgentConfig] = []
        for provider, model in (("anthropic", spec.anthropic), ("openai", spec.openai)):
            values = model.model_dump()
            if base.scripted:
                values["model"] = f"scripted-{provider}"
                values["input_usd_per_million"] = values["output_usd_per_million"] = Decimal(0)
            else:
                values["provider"] = provider
            configs.append(base.model_copy(update=values))
        return await self._create(configs, repeats, max_usd, seed)

    async def run_sweep(
        self, sweep_id: uuid.UUID, *, wait: Wait | None = None, say: Say = lambda line: None
    ) -> None:
        async with self.session() as db:
            first = await self.get(db, sweep_id)
            peer = AgentConfig.model_validate(first.pins).sweep_peer
            if peer is None:
                raise BenchmarkRefusedError("This benchmark is not part of a sweep.")
        for run_id in (sweep_id, peer):
            async with self.session() as db:
                run = await self.get(db, run_id)
                if run.status == BenchmarkStatus.FINISHED:
                    continue
            say(f"benchmark {run_id}")
            await self.run(run_id, wait=wait, say=say)

    async def _create(
        self, configs: list[AgentConfig], repeats: int, max_usd: float | None, seed: int
    ) -> uuid.UUID:
        if not 1 <= repeats <= 20:
            raise BenchmarkRefusedError("Repeat the tasks 1 to 20 times.")
        if not 0 <= seed <= 2_147_483_647 - (repeats - 1):
            raise BenchmarkRefusedError("Every repeat needs a seed between 0 and 2147483647.")
        limit = None if max_usd is None else _spending_limit(max_usd)
        ids = [uuid7() for _ in configs]
        problems = self.tasks.changes()
        if problems:
            raise BenchmarkRefusedError(
                f"The tasks are not what {self.tasks.version} was locked with: "
                + "; ".join(problems)
            )
        lock = self.tasks.lock
        assert lock is not None  # noqa: S101 - changes() reports a missing lock
        async with self._kernel.session_factory() as db:
            uow = UnitOfWork(db, self._kernel.run_queue)
            place = await workspace.ensure(uow, self._projects)
            await uow.commit()
            await self._store_tasks(db)
            for run_id, config in zip(ids, configs, strict=True):
                await self._check_spending(db, place.user_id, config, limit, spent=0)
                if not config.scripted and lock.frozen_on is None:
                    raise BenchmarkRefusedError("Freeze the task set before a paid run.")
                if len(ids) == 2:
                    config = config.model_copy(
                        update={"sweep_peer": ids[1] if run_id == ids[0] else ids[0]}
                    )
                run = BenchmarkRun(
                    id=run_id,
                    status=BenchmarkStatus.INTERRUPTED,
                    stopped="Not started yet.",
                    task_set=self.tasks.version,
                    task_set_sha256=lock.sha256,
                    repeats=repeats,
                    seed=seed,
                    pins=pins_of(config),
                    limit_usd_micros=limit,
                )
                db.add(run)
                await db.flush()
                for position, (repeat, task) in enumerate(
                    (repeat, task) for repeat in range(1, repeats + 1) for task in self.tasks.tasks
                ):
                    db.add(
                        BenchmarkResult(
                            benchmark_id=run.id,
                            task_id=task.id,
                            repeat=repeat,
                            position=position,
                            status=RepeatStatus.OPEN,
                            runs={},
                        )
                    )
            await db.commit()
            return ids[0]

    async def _check_spending(
        self,
        db: AsyncSession,
        user: uuid.UUID,
        config: AgentConfig,
        limit: int | None,
        *,
        spent: int,
    ) -> None:
        if config.scripted:
            return
        if limit is None or limit <= 0:
            raise BenchmarkRefusedError("Give the approved spending limit with --max-usd.")
        if not config.ready:
            raise BenchmarkRefusedError("Set the model and its input and output prices.")
        if not provider_key(self._kernel.settings, config.provider):
            raise BenchmarkRefusedError("Set the provider's key.")
        left = await self._agent.budget.headroom(db, user)
        if left < limit - spent:
            raise BenchmarkRefusedError(
                f"The monthly limits leave ${max(0, left) / 1e6:.2f}, less than the"
                f" ${(limit - spent) / 1e6:.2f} this benchmark may still spend."
            )

    async def _store_tasks(self, db: AsyncSession) -> None:
        stored = {
            row.task_id: row.sha256
            for row in await db.scalars(
                select(BenchmarkTask).where(BenchmarkTask.task_set == self.tasks.version)
            )
        }
        for task in self.tasks.tasks:
            if task.id not in stored:
                db.add(
                    BenchmarkTask(
                        task_set=self.tasks.version,
                        task_id=task.id,
                        sha256=task.sha256,
                        title=task.title,
                        level=task.level,
                        plant=task.plant,
                        content={
                            "verification_method": task.verification_method,
                            "spec": task.spec,
                            "visible": task.visible.document,
                            "held_out": task.held_out.document,
                        },
                    )
                )
            elif stored[task.id] != task.sha256:
                raise BenchmarkRefusedError(
                    f"{task.id} differs from the {self.tasks.version} task that this database"
                    " has results for. Changed tasks need a new set."
                )

    async def get(self, db: AsyncSession, benchmark_id: uuid.UUID) -> BenchmarkRun:
        run = await db.get(BenchmarkRun, benchmark_id, populate_existing=True)
        if run is None:
            raise BenchmarkRefusedError(f"There is no benchmark {benchmark_id}.")
        return run

    async def list(self, db: AsyncSession) -> list[BenchmarkRun]:
        return list(await db.scalars(select(BenchmarkRun).order_by(BenchmarkRun.id.desc())))

    async def results(self, db: AsyncSession, benchmark_id: uuid.UUID) -> list[BenchmarkResult]:
        return list(
            await db.scalars(
                select(BenchmarkResult)
                .where(BenchmarkResult.benchmark_id == benchmark_id)
                .order_by(BenchmarkResult.position)
            )
        )

    async def run(
        self,
        benchmark_id: uuid.UUID,
        *,
        max_usd: float | None = None,
        wait: Wait | None = None,
        say: Say = lambda line: None,
    ) -> None:
        """Do every open repeat, in order. Raises ``BenchmarkStoppedError`` when it cannot go on."""
        async with self.exclusively():
            place, config, seed = await self._prepare(benchmark_id, max_usd)
            stopped = "Interrupted."
            try:
                await self._all(benchmark_id, place, config, seed, wait or self._wait, say)
                stopped = ""
            except BenchmarkStoppedError as reason:
                stopped = str(reason)
                raise
            finally:
                await asyncio.shield(self._close(benchmark_id, stopped))

    async def _prepare(
        self, benchmark_id: uuid.UUID, max_usd: float | None
    ) -> tuple[workspace.Workspace, AgentConfig, int]:
        async with self._kernel.session_factory() as db:
            run = await self.get(db, benchmark_id)
            if run.status == BenchmarkStatus.FINISHED:
                raise BenchmarkRefusedError("This benchmark is finished.")
            if max_usd is not None:
                if run.pins.get("sweep_peer"):
                    raise BenchmarkRefusedError("A sweep keeps its shared spending limit.")
                run.limit_usd_micros = _spending_limit(max_usd)
            lock = self.tasks.lock
            if (
                run.task_set != self.tasks.version
                or lock is None
                or lock.sha256 != run.task_set_sha256
                or self.tasks.changes()
            ):
                raise BenchmarkRefusedError("The tasks changed since this benchmark started.")
            pinned = AgentConfig.model_validate(run.pins)
            if pins_of(pinned) != run.pins:
                raise BenchmarkRefusedError("The prompts changed since this benchmark started.")
            if pinned.scripted != self._agent.config().scripted:
                raise BenchmarkRefusedError("The scripted model was turned on or off since then.")
            config = pinned.model_copy(update={"spending_limit_usd_micros": run.limit_usd_micros})
            await self._check_lower_limit(db, benchmark_id, run.limit_usd_micros)
            place = await workspace.ensure(UnitOfWork(db, self._kernel.run_queue), self._projects)
            spent = await spent_on_benchmark(db, benchmark_id, pinned.sweep_peer)
            await self._check_spending(db, place.user_id, config, run.limit_usd_micros, spent=spent)
            run.status, run.stopped = BenchmarkStatus.RUNNING, None
            seed = run.seed
            await db.commit()
        return place, config, seed

    async def _check_lower_limit(
        self, db: AsyncSession, benchmark_id: uuid.UUID, limit: int | None
    ) -> None:
        """An agent run keeps the limit it was created with, so a lower one must wait for it."""
        for row in await self.results(db, benchmark_id):
            if row.status != RepeatStatus.OPEN or row.agent_run_id is None:
                continue
            run = await self._runs.runs.get_any(db, row.agent_run_id)
            if run is None or RunStatus(run.status).terminal:
                continue
            old = (run.agent_config or {}).get("spending_limit_usd_micros")
            if old is not None and limit is not None and limit < old:
                raise BenchmarkRefusedError(
                    f"An agent run that started with a limit of ${old / 1e6:.2f} is not finished."
                    " Wait until it is, or resume without a lower --max-usd."
                )

    async def _close(self, benchmark_id: uuid.UUID, stopped: str) -> None:
        async with self._kernel.session_factory() as db:
            run = await self.get(db, benchmark_id)
            if stopped:
                run.status, run.stopped = BenchmarkStatus.INTERRUPTED, stopped[:300]
            else:
                run.status, run.stopped = BenchmarkStatus.FINISHED, None
                run.finished_at = utcnow()
            await db.commit()

    # --- the repeats ----------------------------------------------------------------------

    async def _all(
        self,
        benchmark_id: uuid.UUID,
        place: workspace.Workspace,
        config: AgentConfig,
        seed: int,
        wait: Wait,
        say: Say,
    ) -> None:
        async with self._kernel.session_factory() as db:
            rows = await self.results(db, benchmark_id)
            environment = (await self.get(db, benchmark_id)).environment
            # A sweep may change workers between configurations. Probe with an existing
            # program before the second model spends anything, including on resume.
            probes = rows
            if config.sweep_peer:
                peer = await self.get(db, config.sweep_peer)
                if peer.environment:
                    environment = peer.environment
                    probes = [*rows, *await self.results(db, peer.id)]
        in_a_row = 0
        checked = environment is None
        for row in rows:
            if row.status != RepeatStatus.OPEN:
                continue
            if row.agent_run_id is None and not checked:
                await self._check_versions(benchmark_id, place, seed, probes, wait)
                checked = True
            say(f"{row.position + 1}/{len(rows)} {row.task_id}, repeat {row.repeat}")
            task = self.tasks.get(row.task_id)
            work = _Work(benchmark_id, row.id, task, config, seed + row.repeat - 1, place)
            try:
                stages, effort = await self._repeat(work, wait)
            except _DroppedError as fault:
                in_a_row += 1
                say(f"  dropped: {fault}")
                await self._save(row.id, status=RepeatStatus.DROPPED, dropped_reason=str(fault))
                if in_a_row >= MAX_DROPS_IN_A_ROW:
                    raise BenchmarkStoppedError(
                        f"{in_a_row} repeats in a row were dropped ({fault}). Check the run"
                        " worker and its sandbox, then resume."
                    ) from None
                continue
            except _VersionsChangedError:
                raise BenchmarkStoppedError(CHANGED_VERSIONS) from None
            in_a_row = 0
            await self._save(row.id, status=RepeatStatus.SCORED, stages=stages, agent=effort)
            passed = [s for s in Stage if stages[s.value]["held_out"]["passed"]]
            say(f"  held out passed: {', '.join(passed) or 'none'}")

    async def _save(self, result_id: uuid.UUID, **values: Any) -> None:
        async with self._kernel.session_factory.begin() as db:
            row = await db.get_one(BenchmarkResult, result_id)
            for name, value in values.items():
                setattr(row, name, value)

    async def _repeat(self, work: _Work, wait: Wait) -> tuple[dict[str, Any], dict[str, Any]]:
        agent_run = await self._agent_run(work, wait)
        async with self._kernel.session_factory() as db:
            history = await self._agent.history(db, agent_run.id)
            charges = await self._agent.budget.entries(db, agent_run.id)
        first, final = await self._rounds(work, agent_run, history)
        stages: dict[str, Any] = {}
        accepted = history.calls[0].result == "accepted"
        for stage, record in (
            (Stage.FIRST_ANSWER, first if accepted else None),
            (Stage.VALIDATED, first),
            (Stage.REPAIRED, final),
        ):
            visible = held_out = None
            if record is not None:
                visible = held_out = Judgement.of_round(record.result or {})
                if visible.compiled:
                    held_out = await self._judge(work, "held_out", record.program_id, wait)
            stages[stage.value] = {
                "visible": outcome(visible, _scenarios(work.task, "visible")),
                "held_out": outcome(held_out, _scenarios(work.task, "held_out")),
            }
        stages[Stage.STRUCTURED_TEXT.value] = await self._baseline(work, wait)
        started, finished = agent_run.started_at, agent_run.finished_at
        assert started is not None and finished is not None  # noqa: S101 - it was executed
        effort = {
            "rounds": len(history.rounds),
            "calls": len(history.calls),
            "input_tokens": sum(c["input_tokens"] or 0 for c in charges),
            "output_tokens": sum(c["output_tokens"] or 0 for c in charges),
            "cost_usd": sum(
                c["reserved_usd"] if c["cost_usd"] is None else c["cost_usd"] for c in charges
            ),
            "seconds": round((finished - started).total_seconds(), 1),
            "limit_reached": agent_run.status == RunStatus.TIMED_OUT,
        }
        return stages, effort

    async def _rounds(
        self, work: _Work, run: Run, history: AgentHistory
    ) -> tuple[RoundRecord | None, RoundRecord | None]:
        """The rounds of the ``validated`` and ``repaired`` stages; None without a program."""
        done = {r.number: r for r in history.rounds if r.result is not None}
        if run.status in (RunStatus.PASSED, RunStatus.FAILED):
            return done[1], done[run.provenance["selected_round"]]
        if run.failure_category == "no_usable_program":
            return None, None
        if run.status == RunStatus.TIMED_OUT and 1 in done:
            best = min(done.values(), key=lambda r: (*engine.rank(r.result or {}), r.number))
            return done[1], best
        category = run.failure_category or run.status
        if any(call.result in ANSWERED for call in history.calls):
            raise _DroppedError(category)
        # The model never answered, so there is no answer to protect: do it again on resume.
        await self._save(work.result_id, agent_run_id=None)
        raise BenchmarkStoppedError(f"The model gave no answer ({category}). Resume to go on.")

    async def _agent_run(self, work: _Work, wait: Wait) -> Run:
        async with self._kernel.session_factory() as db:
            run_id = (await db.get_one(BenchmarkResult, work.result_id)).agent_run_id
        if run_id is None:
            await self._check_room(work)
            await self._let_members_go_first()
            async with self._kernel.session_factory() as db:
                uow = UnitOfWork(db, self._kernel.run_queue)
                place = work.place
                spec_id = await self._agent.store_task(
                    db, place.organization_id, place.project_id, work.task.spec
                )
                run = await self._runs.runs.create_benchmark(
                    uow,
                    benchmark_id=work.benchmark_id,
                    organization_id=place.organization_id,
                    project_id=place.project_id,
                    user_id=place.user_id,
                    plant=work.task.visible,
                    seed=work.seed,
                    spec_version_id=spec_id,
                    agent_config=work.config.model_dump(mode="json"),
                )
                row = await db.get_one(BenchmarkResult, work.result_id)
                row.agent_run_id, row.spec_id = run.id, spec_id
                run_id = run.id
                await uow.commit()
        run = await self._finished(run_id, wait)
        async with self._kernel.session_factory() as db:
            rounds = (await self._agent.history(db, run_id)).rounds
        judged = any(r.result is not None for r in rounds)
        if run.status in SCORED_ENDS and judged and not await self._same_versions(run):
            # Its answers were steered by the other versions and may not be drawn again.
            await self._save(
                work.result_id, status=RepeatStatus.DROPPED, dropped_reason="versions_changed"
            )
            raise _VersionsChangedError
        return run

    async def _check_room(self, work: _Work) -> None:
        """A repeat starts only when the most it could cost still fits (section 6)."""
        if work.config.scripted and work.config.sweep_peer is None:
            return
        async with self._kernel.session_factory() as db:
            left = min(
                (work.config.spending_limit_usd_micros or 0)
                - await spent_on_benchmark(db, work.benchmark_id, work.config.sweep_peer),
                await self._agent.budget.headroom(db, work.place.user_id),
            )
        needed = worst_repeat(work.config)
        if left < needed:
            action = (
                "The sweep has a fixed limit."
                if work.config.sweep_peer
                else "Resume with a higher --max-usd."
            )
            raise BenchmarkStoppedError(
                f"${left / 1e6:.2f} left. A repeat may cost up to ${needed / 1e6:.2f}. {action}"
            )

    # --- the plain baseline ---------------------------------------------------------------

    async def _baseline(self, work: _Work, wait: Wait) -> dict[str, Any]:
        async with self._kernel.session_factory() as db:
            row = await db.get_one(BenchmarkResult, work.result_id)
            found, spec_id = row.baseline, row.spec_id
        if found is None:
            found = await self._ask_baseline(work, spec_id)
        visible = held_out = None
        if found["program_id"] is not None:
            program = uuid.UUID(found["program_id"])
            visible = held_out = await self._judge(work, "visible", program, wait)
            if visible.compiled:
                held_out = await self._judge(work, "held_out", program, wait)
        return {
            "visible": outcome(visible, _scenarios(work.task, "visible")),
            "held_out": outcome(held_out, _scenarios(work.task, "held_out")),
        }

    async def _ask_baseline(self, work: _Work, spec_id: uuid.UUID | None) -> dict[str, Any]:
        assert spec_id is not None  # noqa: S101 - set with the agent run
        place = work.place
        async with self._kernel.session_factory() as db:
            try:
                answer = await self._agent.structured_text(
                    db,
                    org=place.organization_id,
                    user=place.user_id,
                    spec_id=spec_id,
                    plant=work.task.visible,
                    config=work.config,
                    benchmark=work.benchmark_id,
                )
            except AgentStopError as reason:
                raise BenchmarkStoppedError(
                    f"The model gave no baseline answer ({reason}). Resume to go on."
                ) from None
        async with self._kernel.session_factory.begin() as db:
            program_id = None
            if answer.program is not None:
                version, _ = await self._runs.programs.save(
                    db,
                    place.organization_id,
                    place.project_id,
                    source=answer.program.source,
                    label="Structured Text baseline",
                    created_by=place.user_id,
                    origin=ProgramOrigin.AGENT,
                    scripted=work.config.scripted,
                )
                program_id = str(version.id)
            found = {
                "program_id": program_id,
                "reason": answer.reason,
                "input_tokens": answer.answer.inputs,
                "output_tokens": answer.answer.outputs,
                "cost_usd": answer.answer.cost_usd_micros / 1_000_000,
            }
            (await db.get_one(BenchmarkResult, work.result_id)).baseline = found
        return found

    # --- judging a program ----------------------------------------------------------------

    async def _judge(self, work: _Work, part: str, program_id: uuid.UUID, wait: Wait) -> Judgement:
        """Run a stored program on one part of the task. The same program is run once."""
        async with self._kernel.session_factory() as db:
            program = await self._runs.programs.get_any(db, program_id)
            key = f"{part}:{program.sha256}"
        category = ""
        for attempt in range(SANDBOX_ATTEMPTS):
            async with self._kernel.session_factory() as db:
                made = (await db.get_one(BenchmarkResult, work.result_id)).runs.get(key, [])
            if attempt < len(made):
                run_id = uuid.UUID(made[attempt])
            else:
                run_id = await self._submit(work, part, program_id, key)
            run = await self._finished(run_id, wait)
            if run.status in (RunStatus.PASSED, RunStatus.FAILED):
                if not await self._same_versions(run):
                    await self._forget(work, key, run_id)  # judged again after a resume
                    raise _VersionsChangedError
                async with self._kernel.session_factory() as db:
                    return Judgement.of_report(await self._runs.reports.build(db, run))
            category = run.failure_category or run.status
        raise _DroppedError(category)

    async def _submit(self, work: _Work, part: str, program_id: uuid.UUID, key: str) -> uuid.UUID:
        await self._let_members_go_first()
        async with self._kernel.session_factory() as db:
            uow = UnitOfWork(db, self._kernel.run_queue)
            run = await self._runs.runs.create_benchmark(
                uow,
                benchmark_id=work.benchmark_id,
                organization_id=work.place.organization_id,
                project_id=work.place.project_id,
                user_id=work.place.user_id,
                plant=work.task.visible if part == "visible" else work.task.held_out,
                seed=work.seed,
                program_id=program_id,
            )
            row = await db.get_one(BenchmarkResult, work.result_id)
            row.runs = {**row.runs, key: [*row.runs.get(key, []), str(run.id)]}
            await uow.commit()
            return run.id

    async def _forget(self, work: _Work, key: str, run_id: uuid.UUID) -> None:
        async with self._kernel.session_factory.begin() as db:
            row = await db.get_one(BenchmarkResult, work.result_id)
            row.runs = {**row.runs, key: [made for made in row.runs[key] if made != str(run_id)]}

    # --- waiting --------------------------------------------------------------------------

    async def _let_members_go_first(self) -> None:
        while True:
            async with self._kernel.session_factory() as db:
                if not await self._runs.runs.members_waiting(db):
                    return
            await asyncio.sleep(self.poll_seconds)

    async def _read_run(self, run_id: uuid.UUID) -> Run:
        async with self._kernel.session_factory() as db:
            run = await self._runs.runs.get_any(db, run_id)
        if run is None:
            raise BenchmarkStoppedError(f"The run {run_id} is gone.")
        return run

    async def _wait(self, run_id: uuid.UUID) -> None:
        """Until the run worker has finished the run."""
        waited = 0.0
        while True:
            run = await self._read_run(run_id)
            if RunStatus(run.status).terminal:
                return
            if run.status == RunStatus.QUEUED:
                waited += self.poll_seconds
                if waited > self.queue_patience_seconds:
                    raise BenchmarkStoppedError(
                        "No run worker took the run. Start one, then resume."
                    )
            elif run.heartbeat_at is not None:
                # A worker's own maintenance ends a lost run; without a worker nothing would.
                silent = (utcnow() - run.heartbeat_at).total_seconds()
                patience = self._kernel.settings.run_heartbeat_timeout_seconds
                if silent > patience + self.queue_patience_seconds:
                    raise BenchmarkStoppedError(
                        "The run worker stopped during the run. Start it, then resume."
                    )
            await asyncio.sleep(self.poll_seconds)

    async def _finished(self, run_id: uuid.UUID, wait: Wait) -> Run:
        run = await self._read_run(run_id)
        if not RunStatus(run.status).terminal:
            await wait(run_id)
            run = await self._read_run(run_id)
        if not RunStatus(run.status).terminal:
            raise BenchmarkStoppedError(f"The run {run_id} did not finish.")
        return run

    async def _check_versions(
        self,
        benchmark_id: uuid.UUID,
        place: workspace.Workspace,
        seed: int,
        rows: list[BenchmarkResult],
        wait: Wait,
    ) -> None:
        """Before a resumed benchmark asks a model again, run one of its stored programs: with
        another compiler, runtime or simulator, the answers would be paid for and dropped."""
        for row in rows:
            if row.agent_run_id is None:
                continue
            made = await self._read_run(row.agent_run_id)
            if made.program_id is None or "runtime" not in made.provenance:
                continue
            await self._let_members_go_first()
            async with self._kernel.session_factory() as db:
                uow = UnitOfWork(db, self._kernel.run_queue)
                run = await self._runs.runs.create_benchmark(
                    uow,
                    benchmark_id=benchmark_id,
                    organization_id=place.organization_id,
                    project_id=place.project_id,
                    user_id=place.user_id,
                    plant=self.tasks.get(row.task_id).visible,
                    seed=seed,
                    program_id=made.program_id,
                )
                await uow.commit()
            run = await self._finished(run.id, wait)
            if run.status not in (RunStatus.PASSED, RunStatus.FAILED):
                raise BenchmarkStoppedError(
                    f"A stored program could not be run ({run.failure_category or run.status})."
                    " Check the run worker and its sandbox, then resume."
                )
            if not await self._same_versions(run):
                raise BenchmarkStoppedError(CHANGED_VERSIONS)
            return

    async def _same_versions(self, run: Run) -> bool:
        """Every scored run must come from the same compiler, runtime and simulator.

        A program that does not compile never reached the runtime: what its run does name is
        compared, and what no run has named yet is filled in.
        """
        found, compiler, runtime = (
            run.provenance,
            run.provenance.get("compiler"),
            run.provenance.get("runtime"),
        )
        seen = {
            "simulator_version": found.get("simulator_version"),
            "sandbox_image": found.get("sandbox_image"),
            "runtime_image": runtime and runtime["image"],
            "runtime_version": runtime and runtime["version"],
            "compiler": compiler and f"{compiler['name']} {compiler['version']}",
        }
        named = {name: value for name, value in seen.items() if value}
        async with self._kernel.session_factory.begin() as db:
            assert run.benchmark_id is not None  # noqa: S101 - only its own runs come here
            benchmark = await db.get_one(BenchmarkRun, run.benchmark_id)
            known = benchmark.environment or {}
            if any(known.get(name, value) != value for name, value in named.items()):
                return False
            if peer_id := benchmark.pins.get("sweep_peer"):
                peer = await db.get_one(BenchmarkRun, uuid.UUID(peer_id))
                other = peer.environment or {}
                if any(other.get(name, value) != value for name, value in named.items()):
                    return False
            benchmark.environment = {**known, **named}
        return True

    # --- summaries ------------------------------------------------------------------------

    async def summarize(self, db: AsyncSession, benchmark_id: uuid.UUID) -> Summary:
        run = await self.get(db, benchmark_id)
        results = await self.results(db, benchmark_id)
        stored = {
            row.task_id: {
                "title": row.title,
                "level": row.level,
                "plant": row.plant,
                "verification_method": row.content.get("verification_method", "reference_plant"),
            }
            for row in await db.scalars(
                select(BenchmarkTask).where(BenchmarkTask.task_set == run.task_set)
            )
        }
        shown = {row.task_id: stored[row.task_id] for row in results}
        return await asyncio.to_thread(
            build_summary,
            run,
            results,
            shown,
            spent_usd_micros=await spent_on_benchmark(db, benchmark_id),
            not_publishable=self._problems(run, results),
        )

    def _problems(self, run: BenchmarkRun, results: list[BenchmarkResult]) -> list[str]:
        found: list[str] = []
        if run.task_set == "v2" and run.repeats < 3:
            found.append("The expanded task set needs at least three repeats.")
        if run.status != BenchmarkStatus.FINISHED:
            found.append("The benchmark is not finished.")
        if AgentConfig.model_validate(run.pins).scripted:
            found.append("It used the scripted model, which measures nothing.")
        lock = self.tasks.lock
        if (
            run.task_set != self.tasks.version
            or lock is None
            or lock.frozen_on is None
            or lock.sha256 != run.task_set_sha256
            or self.tasks.changes()
        ):
            found.append("Its tasks are not the frozen task set.")
        if not any(row.status == RepeatStatus.SCORED for row in results):
            found.append("No repeat was scored.")
        elif not (run.environment or {}).keys() >= VERSIONS:
            found.append("No program was judged, so the versions are not known.")
        return found

    async def publish(self, db: AsyncSession, benchmark_id: uuid.UUID) -> uuid.UUID:
        existing = await db.scalar(
            select(BenchmarkSummary.id).where(BenchmarkSummary.benchmark_id == benchmark_id)
        )
        if existing is not None:
            return existing
        summary = await self.summarize(db, benchmark_id)
        if summary.not_publishable:
            raise BenchmarkRefusedError(" ".join(summary.not_publishable))
        row = BenchmarkSummary(benchmark_id=benchmark_id, summary=summary.model_dump(mode="json"))
        db.add(row)
        await db.commit()
        log.info("benchmark.published", summary_id=str(row.id))
        return row.id

    async def published(self, db: AsyncSession) -> list[BenchmarkSummary]:
        return list(await db.scalars(select(BenchmarkSummary).order_by(BenchmarkSummary.id.desc())))

    async def published_one(self, db: AsyncSession, summary_id: uuid.UUID) -> BenchmarkSummary:
        row = await db.get(BenchmarkSummary, summary_id)
        if row is None:
            raise NotFoundError("Benchmark summary not found.")
        return row

    async def compare_published(
        self, db: AsyncSession, left: uuid.UUID, right: uuid.UUID
    ) -> ConfigurationComparison:
        a = Summary.model_validate((await self.published_one(db, left)).summary)
        b = Summary.model_validate((await self.published_one(db, right)).summary)
        try:
            return await asyncio.to_thread(compare, a, b)
        except ValueError as exc:
            raise ConflictError(str(exc)) from exc
