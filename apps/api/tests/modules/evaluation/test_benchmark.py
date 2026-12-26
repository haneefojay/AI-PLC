"""The benchmark runner over the real executor, with ladders interpreted in place of the runtime.

Two small tasks with 5 s scenarios stand in for the real set. No provider is called: the scripted
model or a stub answers. The Docker suite runs the real tasks on the real compiler and runtime.
"""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from collections.abc import Callable, Iterator, Mapping
from dataclasses import replace
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import SecretStr
from pymodbus.client import AsyncModbusTcpClient
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError

from aiplc_agent import providers
from aiplc_core.modules.evaluation import (
    BenchmarkRefusedError,
    BenchmarkService,
    BenchmarkStoppedError,
    TaskSet,
)
from aiplc_core.modules.evaluation.schemas import Summary
from aiplc_core.modules.runs import AgentStopError
from aiplc_core.modules.runs.sandbox import SandboxError
from aiplc_ladder import LadderModel, compile_ladder
from aiplc_ladder.building import coil, nc, no, parallel, rung, series
from aiplc_ladder.testing import LadderInterpreter
from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.diagnostics import CompilerIdentity
from aiplc_simulator.driver.protocol import Job
from aiplc_simulator.loader import load_plant_document
from aiplc_simulator.registry import PlantRegistry

from ...conftest import make_settings
from ..runs.conftest import (
    GOOD,
    InProcessSandbox,
    LatchRuntime,
    Runs,
    fake_compile,
    open_runs,
    write_short_plant,
)

LATCH = series(parallel(no("START_PB"), no("MOTOR")), nc("STOP_PB"), nc("ESTOP"))
PASSING = {"variables": [], "rungs": [rung(LATCH, coil("MOTOR"), id="motor")]}
#: Forgets to latch, so the motor drops when START is released.
FAILING = {
    "variables": [],
    "rungs": [rung(series(no("START_PB"), nc("STOP_PB"), nc("ESTOP")), coil("MOTOR"), id="motor")],
}
#: Passes the visible scenario and ignores STOP, which only the held-out scenario presses.
FITTED = {
    "variables": [],
    "rungs": [
        rung(series(parallel(no("START_PB"), no("MOTOR")), nc("ESTOP")), coil("MOTOR"), id="motor")
    ],
}
REFUSED = {"variables": [], "rungs": [rung(no("GHOST"), coil("MOTOR"), id="motor")]}


def _task(task_id: str, level: int) -> dict[str, Any]:
    press = {"at_s": 0.75, "press": "START_PB", "hold_s": 0.3}
    return {
        "version": 1,
        "id": task_id,
        "title": "Latch the motor",
        "level": level,
        "plant": "motor-start-stop",
        "description": ["START_PB starts the motor and it keeps running.", "STOP_PB stops it."],
        "checks": [
            {
                "id": "A1",
                "text": "The motor keeps running.",
                "expression": "holds(MOTOR, for: 1s) after MOTOR until STOP_PB",
                "from": {"requirements": [1]},
            },
            {
                "id": "A2",
                "text": "STOP stops the motor.",
                "expression": "once(STOP_PB, within: 300ms) not MOTOR until START_PB",
                "from": {"requirements": [2]},
            },
        ],
        "visible": {
            "scenarios": [
                {"id": "start", "description": "Start.", "duration_s": 5, "actions": [press]}
            ]
        },
        "held_out": {
            "scenario": {
                "id": "secret-stop",
                "description": "Secret: start and stop.",
                "duration_s": 5,
                "actions": [press, {"at_s": 2.5, "press": "STOP_PB", "hold_s": 0.3}],
            }
        },
        "programs": {
            "passing": "passing.ladder.json",
            "failing": {
                "file": "failing.ladder.json",
                "description": "No latch.",
                "scenario": "start",
                "fails": "A1",
            },
        },
    }


def write_tasks(folder: Path, plants: Path, count: int) -> TaskSet:
    for number, name in enumerate(["latch-one", "latch-two", "latch-three"][:count], start=1):
        task = folder / "v1" / name
        task.mkdir(parents=True)
        (task / "task.yaml").write_text(yaml.safe_dump(_task(name, number)))
        (task / "passing.ladder.json").write_text(json.dumps(PASSING))
        (task / "failing.ladder.json").write_text(json.dumps(FAILING))
    tasks = TaskSet("v1", directory=folder, plants=PlantRegistry(plants))
    tasks.write_lock(freeze_on=date(2026, 12, 23))
    return tasks


class LadderRuntime(LatchRuntime):
    """Runs the ladder that the job's ST was compiled from."""

    models: Mapping[str, LadderModel]

    def __init__(self, job: Job, models: Mapping[str, LadderModel]) -> None:
        super().__init__(job)
        if "NO BUILD" not in job.program.source:
            self.model = models[job.program.source]
        self.plant = load_plant_document(job.plant).spec

    async def _scan(self) -> None:
        assert self.port is not None
        plc = LadderInterpreter(self.model)
        client = AsyncModbusTcpClient("127.0.0.1", port=self.port)
        await client.connect()
        began = time.monotonic()
        points = [p for p in self.plant.io if p.type == "BOOL"]
        try:
            while True:
                bits = (await client.read_discrete_inputs(0, count=8)).bits
                seen = {p.tag: bits[p.address] for p in points if p.direction == "input"}
                written = plc.scan(seen, int((time.monotonic() - began) * 1000))
                coils = [bool(written["MOTOR"]), bool(written.get("FAULT", False))]
                await client.write_coils(0, coils)
                await asyncio.sleep(0.02)
        finally:
            client.close()


class Bench:
    """A benchmark service on small tasks, and the run worker's part played by the executor."""

    def __init__(self, r: Runs, tasks: TaskSet, monkeypatch: pytest.MonkeyPatch) -> None:
        self.r = r
        self.service: BenchmarkService = r.harness.app.state.modules.evaluation
        self.service.tasks = tasks
        self.service.poll_seconds = 0.05
        self.models: dict[str, LadderModel] = {}
        self.sources: dict[str, Mapping[str, Any]] = {}
        self.learn(PASSING, FAILING, FITTED)
        self.lines: list[str] = []
        #: Runs in the order they were executed; a test may break the n-th sandbox start.
        self.executed: list[uuid.UUID] = []
        self.broken: Callable[[int], bool] = lambda start: False
        starts = 0

        async def start(run_id: uuid.UUID, *, attempt: int, worker_id: str) -> InProcessSandbox:
            nonlocal starts
            starts += 1
            if self.broken(starts):
                raise SandboxError("no container")
            return InProcessSandbox(lambda job: LadderRuntime(job, self.models))

        monkeypatch.setattr(r.sandboxes, "start", start)

    def learn(self, *programs: Mapping[str, Any]) -> None:
        io = [p.model_dump(mode="json") for p in self.service.tasks.get("latch-one").passing.io]
        for program in programs:
            model = LadderModel.model_validate(
                {"version": 1, "name": "agent_program", "io": io, **program}
            )
            source = compile_ladder(model).source
            self.models[source], self.sources[source] = model, program

    def start(self, **options: Any) -> uuid.UUID:
        async def go() -> uuid.UUID:
            return await self.service.start(**options)

        return self.r.portal.call(go)

    async def execute(self, run_id: uuid.UUID) -> None:
        self.executed.append(run_id)
        await self.r.executor.execute(run_id)

    def run(self, benchmark: uuid.UUID, **options: Any) -> Summary:
        async def go() -> None:
            wait = options.pop("wait", self.execute)
            await self.service.run(benchmark, wait=wait, say=self.lines.append, **options)

        self.r.portal.call(go)
        return self.summary(benchmark)

    def summary(self, benchmark: uuid.UUID) -> Summary:
        async def go() -> Summary:
            async with self.service.session() as db:
                return await self.service.summarize(db, benchmark)

        return self.r.portal.call(go)

    def publish(self, benchmark: uuid.UUID) -> uuid.UUID:
        async def go() -> uuid.UUID:
            async with self.service.session() as db:
                return await self.service.publish(db, benchmark)

        return self.r.portal.call(go)

    def row(self, benchmark: uuid.UUID) -> Any:
        [found] = self.r.harness.sql("SELECT * FROM benchmark_runs WHERE id = :id", id=benchmark)
        return found


@pytest.fixture
def make_bench(
    db: Engine,
    database_url: str,
    redis_url: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[Callable[[int], Bench]]:
    plants = tmp_path / "plants"
    write_short_plant(plants)
    monkeypatch.setenv("AIPLC_PLANTS_DIR", str(plants))
    with open_runs(db, make_settings(database_url, redis_url)) as r:
        r.harness.settings.ai_fake = True

        def make(count: int = 1) -> Bench:
            return Bench(r, write_tasks(tmp_path / "tasks", plants, count), monkeypatch)

        yield make


class Model:
    """A stub provider: answers the ladder and the ST requests from two lists."""

    def __init__(self, bench: Bench, monkeypatch: pytest.MonkeyPatch) -> None:
        self.requests: list[providers.Request] = []
        self.ladders: list[Any] = []
        self.sources: list[Any] = []
        s = bench.r.harness.settings
        s.ai_fake = False
        s.ai_model = "stub-model"
        s.anthropic_api_key = SecretStr("not-a-key")
        s.ai_input_usd_per_million, s.ai_output_usd_per_million = Decimal(4), Decimal(20)
        s.ai_global_monthly_budget_usd = s.ai_monthly_budget_usd = 1_000
        monkeypatch.setattr(providers, "complete", self.complete)

    async def complete(
        self, provider: str, key: str, model: str, request: providers.Request, *_: Any
    ) -> providers.Completion:
        self.requests.append(request)
        answers = self.ladders if request.tool == providers.LADDER_TOOL else self.sources
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        text = answer if isinstance(answer, str) else json.dumps(answer)
        return providers.Completion(text, 1_000, 500, None if text else "max_tokens")


def ladder(program: Mapping[str, Any]) -> dict[str, Any]:
    return {**program, "explanation": "An explanation."}


def st(bench: Bench, program: Mapping[str, Any]) -> dict[str, Any]:
    """The program as an ST answer: the soft runtime knows it by the source it compiles to."""
    source = next(s for s, given in bench.sources.items() if given is program)
    return {"source": source, "explanation": "An explanation."}


def held_out(summary: Summary) -> dict[str, tuple[int, int]]:
    return {s.stage: (s.held_out.passed, s.held_out.total) for s in summary.stages}


def reasons(summary: Summary, task: int = 0) -> dict[str, tuple[str | None, str | None]]:
    stages = summary.tasks[task].results[0].stages
    return {
        name: (getattr(stages, name).visible.reason, getattr(stages, name).held_out.reason)
        for name in ("first_answer", "validated", "repaired", "structured_text")
    }


def test_a_scripted_benchmark_scores_every_stage_and_cannot_be_published(
    make_bench: Callable[[int], Bench],
) -> None:
    b = make_bench(2)
    member = b.r.harness.user("member@example.com")
    used = member.get("/v1/me/usage").json()
    benchmark = b.start()
    summary = b.run(benchmark)
    assert b.row(benchmark).status == "finished"
    assert (summary.scored, summary.planned, summary.descriptive_only) == (2, 2, True)
    # The scripted model fails first, then repairs; its ST is right for the simple task only.
    assert reasons(summary) == {
        "first_answer": ("failed_check", "failed_check"),
        "validated": ("failed_check", "failed_check"),
        "repaired": (None, None),
        "structured_text": (None, None),
    }
    assert held_out(summary)["structured_text"] == (1, 2)
    assert held_out(summary)["repaired"] == (2, 2)
    [result] = summary.tasks[0].results
    assert (result.agent.rounds, result.agent.calls, result.agent.limit_reached) == (2, 2, False)
    # Per task: the agent run, a held-out run for each of its two programs, and the baseline's
    # visible run. The scripted baseline is one of those two programs and shares its held-out run.
    assert len(b.executed) == 8
    levels = b.r.harness.sql("SELECT DISTINCT verification_level, benchmark_id FROM runs")
    assert [(x.verification_level, x.benchmark_id) for x in levels] == [
        ("benchmark_task", benchmark)
    ]
    assert summary.environment and summary.environment.compiler == "strucpp 1.0.0"
    assert "scripted" in " ".join(summary.not_publishable)
    with pytest.raises(BenchmarkRefusedError, match="scripted"):
        b.publish(benchmark)
    with pytest.raises(BenchmarkRefusedError, match="finished"):
        b.run(benchmark)
    # Members see nothing of it, and it used none of their quota.
    assert member.get("/v1/benchmark/summaries").json() == {"items": []}
    assert member.get(f"/v1/runs/{b.executed[0]}").status_code == 404
    assert member.get("/v1/me/usage").json() == used


def test_a_paid_benchmark_is_published_without_any_held_out_leak(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders = [ladder(REFUSED), ladder(FAILING), ladder(FITTED)]
    model.sources = [st(b, PASSING)]
    with pytest.raises(BenchmarkRefusedError, match="--max-usd"):
        b.start()
    benchmark = b.start(max_usd=20)
    summary = b.run(benchmark)
    assert reasons(summary) == {
        "first_answer": ("refused_format", "refused_format"),
        "validated": ("failed_check", "failed_check"),
        # Right on what the model saw, wrong on what it did not: the headline shows it.
        "repaired": (None, "failed_check"),
        "structured_text": (None, None),
    }
    # Both are asked the same thing, byte for byte.
    first, *_, plain = model.requests
    assert first.content == plain.content
    assert (first.tool, plain.tool) == (providers.LADDER_TOOL, providers.ST_TOOL)
    assert [r.tool for r in model.requests].count(providers.ST_TOOL) == 1
    # Nothing of the held-out scenario is in any request, or in the agent's run.
    [plan] = b.r.harness.sql("SELECT plan, provenance FROM runs WHERE mode = 'agent'")
    for text in [*(r.system + r.content for r in model.requests), json.dumps(plan.plan)]:
        assert "ecret" not in text and "held-out" not in text
    # A call costs 1,000 input and 500 output tokens: 0.4 + 1 cent.
    assert summary.effort.agent_calls == 3
    assert summary.effort.total_cost_usd == pytest.approx(4 * 0.014)
    assert summary.effort.baseline_cost_usd == pytest.approx(0.014)

    assert summary.not_publishable == []
    published = b.publish(benchmark)
    assert b.publish(benchmark) == published
    c = b.r.harness.user("reader@example.com")
    [item] = c.get("/v1/benchmark/summaries").json()["items"]
    assert (item["id"], item["model"], item["scored"]) == (str(published), "stub-model", 1)
    detail = c.get(f"/v1/benchmark/summaries/{published}")
    assert detail.status_code == 200
    assert Summary.model_validate(detail.json()["summary"]) == summary
    for private in ("not-a-key", "zoralogic.invalid", "organization", "user_id", "PROGRAM"):
        assert private not in detail.text
    assert c.get(f"/v1/benchmark/summaries/{uuid.uuid4()}").status_code == 404
    stranger = b.r.harness.browser()
    assert stranger.get("/v1/benchmark/summaries").status_code == 401
    assert stranger.get(f"/v1/benchmark/summaries/{published}").status_code == 401
    url = f"/v1/benchmark/comparisons?left={published}&right={published}"
    assert stranger.get(url).status_code == 401
    assert c.get(f"/v1/benchmark/comparisons?left={published}&right={benchmark}").status_code == 404
    matched = c.get(url)
    assert matched.status_code == 200
    assert matched.json()["difference"]["held_out"]["repaired"]["value"] == 0
    model.ladders, model.sources = [ladder(PASSING)], [st(b, PASSING)]
    other = b.start(max_usd=20, seed=2)
    b.run(other)
    incompatible = b.publish(other)
    assert (
        c.get(f"/v1/benchmark/comparisons?left={published}&right={incompatible}").status_code == 409
    )
    for statement in (
        "UPDATE benchmark_summaries SET summary = '{}'",
        "UPDATE benchmark_results SET stages = '{}'",
        "UPDATE benchmark_runs SET repeats = 2",
        "UPDATE benchmark_tasks SET sha256 = 'x'",
    ):
        with pytest.raises(DBAPIError):
            b.r.harness.sql(statement)


def test_an_interrupted_benchmark_goes_on_without_drawing_an_answer_again(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders = [ladder(PASSING)]
    model.sources = [st(b, FAILING)]
    benchmark = b.start(max_usd=20)

    async def killed(run_id: uuid.UUID) -> None:
        if b.executed:
            raise BenchmarkStoppedError("killed")
        await b.execute(run_id)

    with pytest.raises(BenchmarkStoppedError, match="killed"):
        b.run(benchmark, wait=killed)
    row = b.row(benchmark)
    assert (row.status, row.stopped) == ("interrupted", "killed")
    assert b.summary(benchmark).not_publishable
    summary = b.run(benchmark)
    assert len(model.requests) == 2
    assert summary.scored == 1
    assert reasons(summary)["structured_text"] == ("failed_check", "failed_check")
    # The three agent stages share one program, which was run on the held-out part once.
    assert len(b.executed) == 4


def test_no_answer_leaves_the_repeat_open(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)

    class Denied(Exception):  # noqa: N818
        status_code = 400

    model.ladders = [Denied(), ladder(PASSING)]
    model.sources = [Denied(), st(b, PASSING)]
    benchmark = b.start(max_usd=20)
    with pytest.raises(BenchmarkStoppedError, match="no answer"):
        b.run(benchmark)
    with pytest.raises(BenchmarkStoppedError, match="no baseline answer"):
        b.run(benchmark)
    summary = b.run(benchmark)
    assert (summary.scored, summary.dropped) == (1, [])
    assert len(model.requests) == 4


def test_a_fault_that_stays_drops_the_repeat_from_every_stage(
    make_bench: Callable[[int], Bench],
) -> None:
    b = make_bench(3)
    # The first held-out run of the first task fails three times (start 1 and 2 are its rounds).
    b.broken = lambda start: start in (3, 4, 5)
    benchmark = b.start()
    summary = b.run(benchmark)
    assert [(d.task, d.reason) for d in summary.dropped] == [("latch-one", "sandbox_error")]
    assert {total for _, total in held_out(summary).values()} == {2}
    assert (summary.scored, summary.planned) == (2, 3)
    assert summary.tasks[0].results == []


def test_two_drops_in_a_row_stop_the_spending(make_bench: Callable[[int], Bench]) -> None:
    b = make_bench(3)
    b.broken = lambda start: True
    benchmark = b.start()
    with pytest.raises(BenchmarkStoppedError, match="2 repeats in a row"):
        b.run(benchmark)
    b.broken = lambda start: False
    summary = b.run(benchmark)
    assert [d.task for d in summary.dropped] == ["latch-one", "latch-two"]
    assert summary.scored == 1


def test_a_model_that_never_gives_a_program_fails_every_stage(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders = [ladder(REFUSED)] * 4
    model.sources = [""]
    benchmark = b.start(max_usd=20)
    summary = b.run(benchmark)
    assert set(reasons(summary).values()) == {("refused_format", "refused_format")}
    assert (summary.scored, summary.effort.agent_calls) == (1, 4)
    # Nothing was judged, so there is nothing to compare with later: not publishable.
    assert "versions" in " ".join(summary.not_publishable)


def test_at_the_time_limit_the_best_finished_round_is_scored(
    make_bench: Callable[[int], Bench],
) -> None:
    b = make_bench(1)
    benchmark = b.start()

    async def short(run_id: uuid.UUID) -> None:
        if not b.executed:
            # Long enough for the first round of 5 s, not for the repair.
            b.r.harness.sql("UPDATE runs SET time_limit_seconds = 8")
        await b.execute(run_id)

    summary = b.run(benchmark, wait=short)
    [result] = summary.tasks[0].results
    assert result.agent.limit_reached
    assert reasons(summary)["repaired"] == ("failed_check", "failed_check")


def test_it_refuses_what_it_cannot_pay_for_or_compare(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    Model(b, monkeypatch)
    s = b.r.harness.settings
    s.ai_monthly_budget_usd = 5
    with pytest.raises(BenchmarkRefusedError, match="monthly limits"):
        b.start(max_usd=20)
    s.ai_output_usd_per_million = Decimal(0)
    with pytest.raises(BenchmarkRefusedError, match="prices"):
        b.start(max_usd=5)
    s.ai_output_usd_per_million = Decimal(20)
    s.anthropic_api_key = None
    with pytest.raises(BenchmarkRefusedError, match="key"):
        b.start(max_usd=5)
    s.anthropic_api_key = SecretStr("not-a-key")
    # A repeat never starts when its worst case does not fit, so none is cut short.
    benchmark = b.start(max_usd=1)
    with pytest.raises(BenchmarkStoppedError, match="may cost up to"):
        b.run(benchmark)
    assert b.r.harness.sql("SELECT * FROM usage_ledger") == []

    def another(version: int) -> str:
        return f"another prompt {version}"

    monkeypatch.setattr("aiplc_agent.engine.st_prompt", another)
    with pytest.raises(BenchmarkRefusedError, match="prompts changed"):
        b.run(benchmark, max_usd=5)


def test_a_changed_task_is_refused(make_bench: Callable[[int], Bench]) -> None:
    b = make_bench(1)
    benchmark = b.start()
    folder = b.service.tasks.directory
    path = folder / "latch-one/task.yaml"
    path.write_text(path.read_text().replace("Latch the motor", "Latch another motor"))
    changed = TaskSet(
        "v1", directory=folder.parent, plants=PlantRegistry(folder.parents[1] / "plants")
    )
    b.service.tasks = changed
    with pytest.raises(BenchmarkRefusedError, match="latch-one: changed"):
        b.start()
    with pytest.raises(BenchmarkRefusedError, match="tasks changed"):
        b.run(benchmark)
    # Even with a new lock, this database knows the task as it was.
    (folder / "lock.json").unlink()
    b.service.tasks = TaskSet(
        "v1", directory=folder.parent, plants=PlantRegistry(folder.parents[1] / "plants")
    )
    b.service.tasks.write_lock()
    with pytest.raises(BenchmarkRefusedError, match="new set"):
        b.start()


NO_BUILD = {
    "source": "PROGRAM Main\n  (* NO BUILD *)\nEND_PROGRAM\n",
    "explanation": "An explanation.",
}


def test_a_program_that_the_runtime_refuses_to_build_is_the_models_failure(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders, model.sources = [ladder(PASSING)], [NO_BUILD]
    summary = b.run(b.start(max_usd=20))
    assert (summary.scored, summary.dropped) == (1, [])
    assert reasons(summary)["structured_text"] == ("compile_error", "compile_error")
    assert held_out(summary) == {
        "first_answer": (1, 1),
        "validated": (1, 1),
        "repaired": (1, 1),
        "structured_text": (0, 1),
    }
    # The agent run, its held-out run and one try of the baseline: a refusal is not retried.
    assert len(b.executed) == 3


def newer_compiler(source: str) -> CompiledProgram | CompileResult:
    made = fake_compile(source)
    compiler = CompilerIdentity(name="strucpp", version="2.0.0")
    if isinstance(made, CompiledProgram):
        return replace(made, result=replace(made.result, compiler=compiler))
    return replace(made, compiler=compiler)


#: The number of runs made before the versions change, and the run that is then made: the agent
#: run, its held-out run, or the baseline's visible run.
@pytest.mark.parametrize("before", [0, 1, 2])
def test_other_versions_stop_it_and_the_first_ones_let_it_go_on(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch, before: int
) -> None:
    b = make_bench(2)
    model = Model(b, monkeypatch)
    model.ladders = [ladder(PASSING)] * 2
    model.sources = [{**NO_BUILD, "source": "SYNTAX ERROR"}] * 2
    benchmark = b.start(max_usd=20)
    executor = b.r.executor

    async def changed(run_id: uuid.UUID) -> None:
        # One whole repeat (three runs) fixes the versions.
        other = len(b.executed) == 3 + before
        monkeypatch.setattr(executor, "_compile", newer_compiler if other else fake_compile)
        await b.execute(run_id)

    with pytest.raises(BenchmarkStoppedError, match="go back to those versions"):
        b.run(benchmark, wait=changed)
    monkeypatch.setattr(executor, "_compile", fake_compile)
    summary = b.run(benchmark)
    assert summary.environment and summary.environment.compiler == "strucpp 1.0.0"
    assert summary.not_publishable == []
    # No answer was drawn again. A judging run is done again; the agent run is not.
    if before == 0:
        assert [(d.task, d.reason) for d in summary.dropped] == [("latch-two", "versions_changed")]
        assert len(model.requests) == 3
    else:
        assert (summary.scored, summary.dropped) == (2, [])
        assert len(model.requests) == 4
        assert len(b.executed) == 7


def test_a_run_at_its_time_limit_names_its_versions_too(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(2)
    benchmark = b.start()

    async def short(run_id: uuid.UUID) -> None:
        # The second task's agent run: another compiler, and time for one round only.
        [run] = b.r.harness.sql("SELECT mode, plant_id FROM runs WHERE id = :id", id=run_id)
        other = run.mode == "agent" and run.plant_id == "latch-two"
        if other:
            b.r.harness.sql("UPDATE runs SET time_limit_seconds = 8 WHERE id = :id", id=run_id)
        monkeypatch.setattr(b.r.executor, "_compile", newer_compiler if other else fake_compile)
        await b.execute(run_id)

    with pytest.raises(BenchmarkStoppedError, match="go back to those versions"):
        b.run(benchmark, wait=short)
    [run] = b.r.harness.sql("SELECT provenance FROM runs WHERE status = 'timed_out'")
    assert run.provenance["runtime"]["version"] == "v4.4.1"
    assert [d.reason for d in b.summary(benchmark).dropped] == ["versions_changed"]


def test_a_compile_error_before_the_time_limit_names_its_compiler(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(2)
    compiled: list[str] = []

    def refuses(source: str) -> CompileResult:
        compiled.append(source)
        if len(compiled) > 1:
            time.sleep(4)  # the second round never gets to a result
        made = newer_compiler("SYNTAX ERROR")
        assert isinstance(made, CompileResult)
        return made

    async def short(run_id: uuid.UUID) -> None:
        [run] = b.r.harness.sql("SELECT mode, plant_id FROM runs WHERE id = :id", id=run_id)
        other = run.mode == "agent" and run.plant_id == "latch-two"
        if other:
            b.r.harness.sql("UPDATE runs SET time_limit_seconds = 3 WHERE id = :id", id=run_id)
        monkeypatch.setattr(b.r.executor, "_compile", refuses if other else fake_compile)
        await b.execute(run_id)

    benchmark = b.start()
    with pytest.raises(BenchmarkStoppedError, match="go back to those versions"):
        b.run(benchmark, wait=short)
    [run] = b.r.harness.sql("SELECT provenance FROM runs WHERE status = 'timed_out'")
    assert run.provenance["compiler"]["version"] == "2.0.0"
    assert [d.reason for d in b.summary(benchmark).dropped] == ["versions_changed"]


def test_a_resume_with_the_wrong_versions_asks_no_model(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(3)
    model = Model(b, monkeypatch)
    model.ladders = [ladder(PASSING)] * 3
    model.sources = [st(b, PASSING)] * 3
    benchmark = b.start(max_usd=20)

    async def newer_after_the_first(run_id: uuid.UUID) -> None:
        other = len(b.executed) >= 3
        monkeypatch.setattr(b.r.executor, "_compile", newer_compiler if other else fake_compile)
        await b.execute(run_id)

    for _ in range(3):
        with pytest.raises(BenchmarkStoppedError, match="go back to those versions"):
            b.run(benchmark, wait=newer_after_the_first)
        # One answer was lost before anyone knew; no resume loses another.
        assert len(model.requests) == 3
        assert [d.task for d in b.summary(benchmark).dropped] == ["latch-two"]
    monkeypatch.setattr(b.r.executor, "_compile", fake_compile)
    summary = b.run(benchmark)
    assert (summary.scored, summary.planned) == (2, 3)


def test_other_versions_without_an_answer_drop_nothing(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders, model.sources = [ladder(PASSING)], [st(b, PASSING)]
    answer, silent = model.complete, [True]

    async def complete(*given: Any) -> providers.Completion:
        if silent[0]:
            await asyncio.sleep(30)
        return await answer(*given)

    monkeypatch.setattr(providers, "complete", complete)

    async def short(run_id: uuid.UUID) -> None:
        b.r.harness.sql("UPDATE runs SET time_limit_seconds = 2 WHERE id = :id", id=run_id)
        await b.execute(run_id)

    benchmark = b.start(max_usd=20)
    b.r.harness.sql(
        'UPDATE benchmark_runs SET environment = \'{"simulator_version": "0.0.1"}\'::jsonb'
    )
    with pytest.raises(BenchmarkStoppedError, match="no answer"):
        b.run(benchmark, wait=short)
    assert b.summary(benchmark).dropped == []


def test_a_worker_that_died_does_not_hold_the_benchmark(
    make_bench: Callable[[int], Bench],
) -> None:
    b = make_bench(1)
    b.service.queue_patience_seconds = 1
    benchmark = b.start()
    future = b.r.portal.start_task_soon(lambda: b.service.run(benchmark))
    time.sleep(0.5)
    b.r.harness.sql(
        "UPDATE runs SET status = 'compiling', worker_id = 'dead', started_at = now(),"
        " heartbeat_at = now() - interval '1 hour'"
    )
    with pytest.raises(BenchmarkStoppedError, match="worker stopped during the run"):
        future.result(timeout=20)


def test_a_lower_limit_waits_for_the_agent_run_that_has_a_higher_one(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders, model.sources = [ladder(PASSING)], [st(b, PASSING)]
    benchmark = b.start(max_usd=20)
    left: list[uuid.UUID] = []

    async def stop(run_id: uuid.UUID) -> None:
        left.append(run_id)
        raise BenchmarkStoppedError("stopped by the operator")

    with pytest.raises(BenchmarkStoppedError, match="operator"):
        b.run(benchmark, wait=stop)
    with pytest.raises(BenchmarkRefusedError, match=r"limit of \$20.00 is not finished"):
        b.run(benchmark, max_usd=6)
    assert b.row(benchmark).limit_usd_micros == 20_000_000
    b.r.portal.call(b.execute, left[0])
    assert b.run(benchmark, max_usd=6).scored == 1
    assert b.row(benchmark).limit_usd_micros == 6_000_000


def test_both_costs_hold_every_attempt(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)

    class Overloaded(Exception):  # noqa: N818
        status_code = 529

    # An error status costs nothing; what a timeout costs is unknown, so its reservation stays.
    model.ladders = [Overloaded(), TimeoutError(), ladder(PASSING)]
    model.sources = [Overloaded(), TimeoutError(), st(b, PASSING)]
    summary = b.run(b.start(max_usd=20))
    charges = b.r.harness.sql("SELECT cost, reserved FROM usage_ledger ORDER BY id")
    assert [c.cost for c in charges] == [0, None, 14_000] * 2
    agent, baseline = (c.reserved / 1e6 + 0.014 for c in (charges[1], charges[4]))
    assert summary.effort.agent_cost_usd == pytest.approx(agent)
    assert summary.effort.baseline_cost_usd == pytest.approx(baseline)
    assert summary.effort.total_cost_usd == pytest.approx(agent + baseline)


def test_a_provider_that_stays_down_is_logged_with_its_attempts(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    b = make_bench(1)
    model = Model(b, monkeypatch)
    model.ladders = [TimeoutError()] * 3
    with pytest.raises(BenchmarkStoppedError, match="no answer"):
        b.run(b.start(max_usd=20))
    [row] = b.r.harness.sql("SELECT entry FROM agent_log_entries")
    assert (row.entry["result"], row.entry["attempts"]) == ("provider_error", 3)


def test_members_go_first(make_bench: Callable[[int], Bench]) -> None:
    b = make_bench(1)
    member = b.r.harness.user("first@example.com")
    waiting = b.r.new_run(member, GOOD)
    benchmark = b.start()
    future = b.r.portal.start_task_soon(lambda: b.service.run(benchmark, wait=b.execute))
    time.sleep(0.5)
    assert b.r.harness.sql("SELECT * FROM runs WHERE benchmark_id IS NOT NULL") == []
    assert member.post(f"/v1/runs/{waiting['id']}/cancel").status_code == 202
    future.result(timeout=90)
    assert b.row(benchmark).status == "finished"


def test_a_stop_during_the_baseline_is_not_an_agent_failure() -> None:
    """The two kinds of stop are different types: one ends a run, the other pauses a benchmark."""
    assert not issubclass(BenchmarkStoppedError, AgentStopError)


def test_scripted_sweep_pins_two_runs_and_resumes(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    from aiplc_core.modules.evaluation.service import SweepConfig

    b = make_bench(1)
    model = {"model": "fixture", "input_usd_per_million": 1, "output_usd_per_million": 1}
    spec = SweepConfig.model_validate(dict(scripted=True, anthropic=model, openai=model))

    async def create(repeats: int) -> uuid.UUID:
        return await b.service.start_sweep(spec, max_usd=1, repeats=repeats)

    with pytest.raises(BenchmarkRefusedError, match="three repeats"):
        b.r.portal.call(create, 2)
    first = b.r.portal.call(create, 3)
    second = uuid.UUID(b.row(first).pins["sweep_peer"])
    assert b.row(second).pins["sweep_peer"] == str(first)
    with pytest.raises(BenchmarkRefusedError, match="shared spending"):
        b.run(second, max_usd=2)

    async def resume() -> None:
        await b.service.run_sweep(first, wait=b.execute)

    b.run(first)
    with monkeypatch.context() as changed:
        changed.setattr(b.r.executor, "_compile", newer_compiler)
        with pytest.raises(BenchmarkStoppedError, match="go back to those versions"):
            b.r.portal.call(resume)
    assert b.summary(second).scored == 0
    assert (
        b.r.harness.sql(
            "SELECT 1 FROM benchmark_results WHERE benchmark_id = :second"
            " AND agent_run_id IS NOT NULL",
            second=second,
        )
        == []
    )
    b.r.portal.call(resume)
    calls = len(b.executed)
    b.r.portal.call(resume)
    assert len(b.executed) == calls
    for run in (first, second):
        summary = b.summary(run)
        assert summary.scored == 3
        assert summary.model.provider == "fixture"
        assert summary == b.summary(run)
        with pytest.raises(BenchmarkRefusedError, match="scripted"):
            b.publish(run)


def test_sweep_checks_both_providers_before_spending(
    make_bench: Callable[[int], Bench], monkeypatch: pytest.MonkeyPatch
) -> None:
    from aiplc_core.modules.evaluation.service import SweepConfig

    b = make_bench(1)
    stub = Model(b, monkeypatch)
    model = {"model": "stub", "input_usd_per_million": 1, "output_usd_per_million": 2}
    spec = SweepConfig.model_validate(dict(anthropic=model, openai={**model, "model": "other"}))

    async def create() -> uuid.UUID:
        return await b.service.start_sweep(spec, max_usd=2)

    for invalid in (float("nan"), float("inf"), 0, -1, 0.0000001, 1e15):
        with pytest.raises(BenchmarkRefusedError, match="positive spending limit"):
            b.start(max_usd=invalid)
    with pytest.raises(BenchmarkRefusedError, match="seed"):
        b.start(seed=2_147_483_646, repeats=3, max_usd=2)
    b.r.harness.settings.openai_api_key = None
    with pytest.raises(BenchmarkRefusedError, match="key"):
        b.r.portal.call(create)
    assert not b.r.harness.sql("SELECT id FROM benchmark_runs")
    b.r.harness.settings.openai_api_key = SecretStr("not-a-real-key")
    first = b.r.portal.call(create)
    a = b.row(first)
    other = b.row(uuid.UUID(a.pins["sweep_peer"]))
    assert (a.pins["provider"], other.pins["provider"]) == ("anthropic", "openai")
    assert (a.pins["model"], other.pins["model"]) == ("stub", "other")
    assert a.limit_usd_micros == other.limit_usd_micros == 2_000_000
    assert a.task_set_sha256 == other.task_set_sha256
    assert not stub.requests
