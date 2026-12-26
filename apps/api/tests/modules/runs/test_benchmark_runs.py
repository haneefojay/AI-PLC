"""The runs module's internal way in for the benchmark (docs/specs/runs.md section 11)."""

from __future__ import annotations

import json
import uuid
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient

from aiplc_agent.engine import EXAMPLE
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.agent import AgentConfig
from aiplc_core.modules.agent.bench import bench
from aiplc_core.modules.runs.sandbox import SandboxError
from aiplc_core.modules.usage import BudgetError, Ceiling

from .conftest import InProcessSandbox, Runs
from .test_agent import BAD, GOOD, ladder

BENCHMARK = uuid.UUID("01900000-0000-7000-8000-000000000001")
TASK = bench(EXAMPLE)


def start(r: Runs, client: TestClient, **changes: Any) -> str:
    """An agent run of a task, created as the evaluation module does."""
    modules = r.harness.app.state.modules
    me = client.get("/v1/me").json()
    project = uuid.UUID(r.project(client, "Benchmark"))
    org = uuid.UUID(me["active_organization_id"])

    async def create() -> str:
        kernel = r.harness.app.state.kernel
        async with kernel.session_factory() as db:
            uow = UnitOfWork(db, kernel.run_queue)
            config: AgentConfig = modules.agent.config().model_copy(update=changes)
            run = await modules.runs.runs.create_benchmark(
                uow,
                benchmark_id=BENCHMARK,
                organization_id=org,
                project_id=project,
                user_id=uuid.UUID(me["user"]["id"]),
                plant=TASK,
                seed=1,
                spec_version_id=await modules.agent.store_task(db, org, project, EXAMPLE),
                agent_config=config.model_dump(mode="json"),
            )
            await uow.commit()
            return str(run.id)

    return r.portal.call(create)


def script(r: Runs, monkeypatch: pytest.MonkeyPatch, *kinds: str) -> list[str]:
    r.harness.settings.ai_fake = True
    left = iter(kinds)
    stages: list[str] = []

    def fixture(payload: str) -> str:
        stages.append(json.loads(payload)["stage"])
        return json.dumps(ladder(next(left)))

    monkeypatch.setattr(r.harness.app.state.modules.agent, "fixture", fixture)
    return stages


def fail_starts(r: Runs, monkeypatch: pytest.MonkeyPatch, *attempts: int) -> list[int]:
    """The sandbox cannot start at these attempts (counted from 1)."""
    made: list[int] = []
    start = r.sandboxes.start

    async def flaky(run_id: uuid.UUID, *, attempt: int, worker_id: str) -> InProcessSandbox:
        made.append(len(made) + 1)
        if made[-1] in attempts:
            raise SandboxError("no container")
        return await start(run_id, attempt=attempt, worker_id=worker_id)

    monkeypatch.setattr(r.sandboxes, "start", flaky)
    return made


def test_a_task_runs_on_its_own_plant_and_uses_no_quota(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = runs_harness
    script(r, monkeypatch, BAD, GOOD)
    c = r.harness.user("operator@example.com")
    before = c.get("/v1/me/usage").json()["runs"]
    run = start(r, c)
    assert run in [str(i) for i in r.recorder.run_ids]
    r.execute(run)
    report = c.get(f"/v1/runs/{run}/report").json()
    assert report["status"] == "passed"
    assert report["verification_level"] == "benchmark_task"
    assert report["plant"]["version"] == TASK.version
    assert "simulation_retries" not in report["provenance"]
    assert c.get("/v1/me/usage").json()["runs"]["used_today"] == before["used_today"]


def test_no_route_reaches_the_benchmark_path(runs_harness: Runs) -> None:
    r = runs_harness
    c = r.harness.user("member@example.com")
    program = r.program(c, r.project(c))
    body = {"program_id": program["id"], "plant_id": "motor-start-stop"}
    extras: list[dict[str, Any]] = [
        {"benchmark_id": str(BENCHMARK)},
        {"agent_config": {}},
        {"verification_level": "benchmark_task"},
        {"plan": {"bench": {}}},
    ]
    for extra in extras:
        assert c.post("/v1/runs", json={**body, **extra}).status_code == 422


def test_a_sandbox_fault_is_tried_again_with_the_same_program(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = runs_harness
    stages = script(r, monkeypatch, BAD, GOOD)
    made = fail_starts(r, monkeypatch, 1, 2, 4)
    c = r.harness.user("flaky@example.com")
    run = start(r, c)
    r.execute(run)
    report = c.get(f"/v1/runs/{run}/report").json()
    assert report["status"] == "passed", report
    # Two in round 1 and one in round 2, and no answer was drawn again.
    assert report["provenance"]["simulation_retries"] == 3
    assert stages == ["generate", "repair"]
    assert len(made) == 5
    rounds = c.get(f"/v1/runs/{run}/rounds").json()
    assert [x["round"] for x in rounds] == [1, 2]


def test_a_sandbox_fault_that_stays_ends_the_run_without_a_verdict(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = runs_harness
    stages = script(r, monkeypatch, GOOD)
    made = fail_starts(r, monkeypatch, 1, 2, 3)
    c = r.harness.user("down@example.com")
    run = start(r, c)
    r.execute(run)
    found = c.get(f"/v1/runs/{run}").json()
    assert (found["status"], found["failure_category"]) == ("error", "sandbox_error")
    assert (len(made), stages) == (3, ["generate"])


def test_a_benchmark_stops_at_its_own_ceiling(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = runs_harness
    s = r.harness.settings
    script(r, monkeypatch, BAD, BAD, BAD)
    s.ai_global_monthly_budget_usd = 100
    s.ai_monthly_budget_usd = 100
    s.ai_input_usd_per_million = s.ai_output_usd_per_million = Decimal(1)
    c = r.harness.user("ceiling@example.com")

    async def never(*_: Any) -> None:
        """The provider never reports what a call cost, so its whole reservation counts."""

    monkeypatch.setattr(r.harness.app.state.modules.agent.budget, "settle", never)
    # One call reserves 16,000 output tokens and its prompt; two do not fit.
    run = start(r, c, spending_limit_usd_micros=60_000)
    r.execute(run)
    found = c.get(f"/v1/runs/{run}").json()
    assert (found["status"], found["failure_category"]) == ("error", "budget_exhausted")
    charged = r.harness.sql("SELECT benchmark_id, run_id FROM usage_ledger")
    assert [(str(x.benchmark_id), str(x.run_id)) for x in charged] == [(str(BENCHMARK), run)]


def test_the_ceiling_counts_only_its_own_benchmark(runs_harness: Runs) -> None:
    r = runs_harness
    r.harness.settings.ai_global_monthly_budget_usd = 1
    guard = r.harness.app.state.modules.agent.budget

    def reserve(maximum: int, benchmark: uuid.UUID | None, peer: uuid.UUID | None = None) -> None:
        call: dict[str, Any] = {
            "user": uuid.uuid4(),
            "org": uuid.uuid4(),
            "run": None,
            "conversation": None,
            "provider": "fixture",
            "model": "scripted",
            "maximum": maximum,
            "ceiling": None if benchmark is None else Ceiling(benchmark, 100, peer),
        }

        async def go() -> None:
            await guard.reserve(**call)

        r.portal.call(go)

    reserve(500, None)
    reserve(60, BENCHMARK)
    reserve(100, uuid.uuid4())
    with pytest.raises(BudgetError, match="budget_exhausted"):
        reserve(41, BENCHMARK)
    reserve(40, BENCHMARK)
    first, second = uuid.uuid4(), uuid.uuid4()
    reserve(60, first, second)
    with pytest.raises(BudgetError, match="budget_exhausted"):
        reserve(41, second, first)
    reserve(40, second, first)
    with pytest.raises(BudgetError, match="budget_exhausted"):
        reserve(1, first, second)


def test_a_round_that_the_runtime_refuses_to_build_is_repaired(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Our own ladder compiler never makes such a program; if it did, the loop goes on."""
    r = runs_harness
    r.harness.settings.ai_fake = True
    asked: list[dict[str, Any]] = []

    def fixture(payload: str) -> str:
        asked.append(json.loads(payload))
        answer = ladder(GOOD)
        if len(asked) == 1:
            answer["rungs"][0]["comment"] = "NO BUILD"
        return json.dumps(answer)

    monkeypatch.setattr(r.harness.app.state.modules.agent, "fixture", fixture)
    c = r.harness.user("refused@example.com")
    run = start(r, c)
    r.execute(run)
    report = c.get(f"/v1/runs/{run}/report").json()
    assert report["status"] == "passed", report
    assert [a["stage"] for a in asked] == ["generate", "repair"]
    [problem] = asked[1]["data"]["feedback"]["compile"]["diagnostics"]
    assert "cannot build" in problem["message"]
    # Every tool that the live log says was called also has its one result.
    events = r.harness.sql(
        "SELECT type, data FROM run_events WHERE run_id = :id AND type LIKE 'tool%' ORDER BY seq",
        id=run,
    )
    first = [(e.type, e.data["tool"]) for e in events if e.data["round"] == 1]
    assert first[-4:] == [
        ("tool_call", "compile_program"),
        ("tool_result", "compile_program"),
        ("tool_call", "run_simulation"),
        ("tool_result", "run_simulation"),
    ]


def test_the_versions_survive_a_retry_that_ends_in_a_refusal(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = runs_harness
    r.harness.settings.ai_fake = True

    def fixture(payload: str) -> str:
        answer = ladder(GOOD)
        answer["rungs"][0]["comment"] = "NO BUILD"
        return json.dumps(answer)

    monkeypatch.setattr(r.harness.app.state.modules.agent, "fixture", fixture)
    fail_starts(r, monkeypatch, 1)
    c = r.harness.user("retried@example.com")
    run = start(r, c, round_cap=1)
    r.execute(run)
    report = c.get(f"/v1/runs/{run}/report").json()
    assert (report["status"], report["failure_category"]) == ("failed", "compile_error")
    assert report["provenance"]["simulation_retries"] == 1
    assert report["provenance"]["runtime"]["version"] == "v4.4.1"
