"""How runs end other than by a verdict (docs/specs/runs.md §3, ADR-0016 §3): cancel, time
limit, a lost worker, a duplicate message, a sandbox that lies, and the database's guards."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

import pytest
import sqlalchemy as sa
from sqlalchemy.exc import DBAPIError

from aiplc_core.modules import runs
from aiplc_core.modules.runs import FailureCategory, RunStatus
from aiplc_core.modules.runs.events import Outbox
from aiplc_simulator.driver.protocol import (
    MAX_OUTBOUND_LINE,
    ScenarioStarted,
    TraceChunk,
    TraceEnd,
    dump_line,
    parse_outbound,
)
from aiplc_simulator.trace import Trace, canonical_json, canonical_sha256

from .conftest import BAD, GOOD, InProcessSandbox, InProcessSandboxes, LatchRuntime, Runs


def events_of(harness: Runs, run_id: str) -> list[Any]:
    return harness.harness.sql(
        "SELECT seq, type, data FROM run_events WHERE run_id = :id ORDER BY seq", id=run_id
    )


def test_cancelling_a_running_run_stops_the_sandbox(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    future = runs_harness.start_execute(run["id"])
    runs_harness.wait_for(
        ada, run["id"], lambda r: r["status"] == "simulating" and r["current_scenario"] == "again"
    )
    response = ada.post(f"/v1/runs/{run['id']}/cancel")
    assert response.status_code == 202 and response.json()["cancel_requested_at"] is not None
    assert response.json()["status"] == "simulating"
    future.result(timeout=30)

    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "cancelled" and done["failure_category"] == "cancelled"
    assert runs_harness.sandboxes.started[0].torn_down
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert [s["outcome"] for s in report["scenarios"]] == ["passed", "not_run"]
    assert report["error"] == {"message": "Cancelled by a member."}
    assert events_of(runs_harness, run["id"])[-1].type == "completed"


def test_a_run_past_its_time_limit_times_out(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    runs_harness.harness.sql("UPDATE runs SET time_limit_seconds = 3 WHERE id = :id", id=run["id"])
    runs_harness.execute(run["id"])
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "timed_out" and done["failure_category"] == "time_limit"
    assert runs_harness.sandboxes.started[0].torn_down


def test_a_compile_timeout_says_so_and_concludes_nothing(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD + "(* SLOW COMPILE *)")
    runs_harness.execute(run["id"])
    ended = ada.get(f"/v1/runs/{run['id']}").json()
    assert (ended["status"], ended["failure_category"]) == ("error", "internal")
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert report["error"]["message"] == (
        "The compiler did not finish in time. Nothing is concluded about the program; try again."
    )
    assert {s["outcome"] for s in report["scenarios"]} == {"not_run"}
    assert runs_harness.sandboxes.started == []


def test_a_runtime_that_never_polls_the_plant_is_an_error(runs_harness: Runs) -> None:
    runs_harness.sandboxes.poll = False
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    runs_harness.execute(run["id"])
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "error" and done["failure_category"] == "plant_not_polled"
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert "never polled" in report["error"]["message"]


def test_a_duplicate_message_executes_once(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BAD)
    runs_harness.execute(run["id"])
    seq = ada.get(f"/v1/runs/{run['id']}").json()["last_event_seq"]
    runs_harness.execute(run["id"])  # redelivered
    assert len(runs_harness.sandboxes.started) == 1
    again = ada.get(f"/v1/runs/{run['id']}").json()
    assert again["status"] == "failed" and again["last_event_seq"] == seq


def test_a_lost_worker_ends_the_run_and_it_is_never_executed_again(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    harness = runs_harness.harness
    kernel = harness.app.state.kernel
    module = harness.app.state.modules.runs

    # A worker claimed the run, then died: its heartbeat stopped ten minutes ago.
    harness.sql(
        "UPDATE runs SET status = 'compiling', worker_id = 'dead', attempt = 1,"
        " started_at = now(), heartbeat_at = now() - interval '10 minutes' WHERE id = :id",
        id=run["id"],
    )
    expired = runs_harness.portal.call(
        lambda: runs.maintenance.expire_lost(
            kernel.session_factory,
            kernel.redis,
            module.runs,
            heartbeat_timeout=timedelta(seconds=90),
        )
    )
    assert expired == 1
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "error" and done["failure_category"] == "worker_lost"

    runs_harness.execute(run["id"])  # the message comes back after the idle timeout
    assert runs_harness.sandboxes.started == []
    assert ada.get(f"/v1/runs/{run['id']}").json()["status"] == "error"


class LyingSandbox(InProcessSandbox):
    """Claims every assertion passed, with a consistent hash: only re-judging catches it."""

    def __init__(self, runtime: Any) -> None:
        super().__init__(runtime)
        self._chunks: list[str] = []
        self._pending: list[bytes] = []

    async def read_line(self) -> bytes:
        if self._pending:
            return self._pending.pop(0)
        line = await super().read_line()
        if not line:
            return line
        message = parse_outbound(line)
        if isinstance(message, TraceChunk):
            self._chunks.append(message.data)
            return await self.read_line()
        if isinstance(message, TraceEnd):
            trace = Trace.model_validate_json("".join(self._chunks))
            self._chunks = []
            forged = trace.model_copy(
                update={
                    "outcome": "passed",
                    "assertions": [
                        a.model_copy(update={"status": "passed", "failures": []})
                        for a in trace.assertions
                    ],
                }
            )
            text = canonical_json(forged)
            end = TraceEnd(
                scenario=message.scenario,
                chunks=1,
                bytes=len(text.encode()),
                sha256=canonical_sha256(text),
            )
            self._pending.append(dump_line(end, limit=MAX_OUTBOUND_LINE))
            chunk = TraceChunk(scenario=message.scenario, index=0, data=text)
            return dump_line(chunk, limit=MAX_OUTBOUND_LINE)
        return line


class LyingSandboxes(InProcessSandboxes):
    async def start(self, run_id: uuid.UUID, *, attempt: int, worker_id: str) -> InProcessSandbox:
        sandbox = LyingSandbox(LatchRuntime)
        self.started.append(sandbox)
        return sandbox


def test_a_trace_whose_verdict_disagrees_with_the_worker_is_an_error(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BAD)
    lying = LyingSandboxes()
    runs_harness.executor._sandboxes = lying  # pyright: ignore[reportPrivateUsage]
    runs_harness.execute(run["id"])
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "error" and done["failure_category"] == "trace_invalid"
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert all(s["outcome"] == "not_run" for s in report["scenarios"])
    assert lying.started[0].torn_down


class RenamingSandbox(InProcessSandbox):
    """Announces a signal list that differs from the plant's (a renamed tag)."""

    async def read_line(self) -> bytes:
        line = await super().read_line()
        if not line:
            return line
        message = parse_outbound(line)
        if isinstance(message, ScenarioStarted):
            renamed = [message.signals[0].model_copy(update={"name": "RENAMED"})]
            forged = message.model_copy(update={"signals": renamed + message.signals[1:]})
            return dump_line(forged, limit=MAX_OUTBOUND_LINE)
        return line


class RenamingSandboxes(InProcessSandboxes):
    async def start(self, run_id: uuid.UUID, *, attempt: int, worker_id: str) -> InProcessSandbox:
        sandbox = RenamingSandbox(LatchRuntime)
        self.started.append(sandbox)
        return sandbox


def test_a_signal_list_that_does_not_match_the_plant_is_an_error(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada)
    renaming = RenamingSandboxes()
    runs_harness.executor._sandboxes = renaming  # pyright: ignore[reportPrivateUsage]
    runs_harness.execute(run["id"])
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "error" and done["failure_category"] == "trace_invalid"
    assert renaming.started[0].torn_down


def test_a_corrupted_stored_trace_is_never_served(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    runs_harness.execute(run["id"])
    harness = runs_harness.harness
    with harness.db.begin() as connection:
        connection.execute(sa.text("ALTER TABLE run_traces DISABLE TRIGGER run_traces_immutable"))
        connection.execute(
            sa.text("UPDATE run_traces SET sha256 = :sha WHERE run_id = :id"),
            {"sha": "0" * 64, "id": run["id"]},
        )
        connection.execute(sa.text("ALTER TABLE run_traces ENABLE TRIGGER run_traces_immutable"))
    for encoding in ("identity", "gzip"):
        response = ada.get(
            f"/v1/runs/{run['id']}/trace",
            params={"scenario": "short"},
            headers={"Accept-Encoding": encoding},
        )
        assert response.status_code == 500
        assert response.json()["error"]["code"] == "internal_error"


# --- database guards ------------------------------------------------------------------------


def _fails(harness: Runs, statement: str, **params: Any) -> str:
    with pytest.raises(DBAPIError) as caught:
        harness.harness.sql(statement, **params)
    return str(caught.value)


def test_finished_runs_traces_and_programs_cannot_change(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BAD)
    runs_harness.execute(run["id"])
    rid = run["id"]
    assert "cannot change" in _fails(
        runs_harness,
        "UPDATE runs SET status = 'passed', failure_category = NULL WHERE id = :id",
        id=rid,
    )
    assert "cannot change" in _fails(
        runs_harness, "UPDATE runs SET error_message = 'x' WHERE id = :id", id=rid
    )
    assert "immutable" in _fails(
        runs_harness, "UPDATE run_traces SET size_bytes = 1 WHERE run_id = :id", id=rid
    )
    assert "immutable" in _fails(
        runs_harness, "UPDATE run_scenarios SET outcome = 'passed' WHERE run_id = :id", id=rid
    )
    assert "immutable" in _fails(
        runs_harness, "UPDATE assertion_results SET status = 'passed' WHERE run_id = :id", id=rid
    )
    assert "immutable" in _fails(
        runs_harness, "UPDATE run_events SET data = '{}' WHERE run_id = :id", id=rid
    )
    assert "immutable" in _fails(
        runs_harness,
        "UPDATE program_versions SET source = 'x' WHERE id = :id",
        id=run["program_id"],
    )


def test_runs_only_move_along_allowed_transitions(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    rid = run["id"]
    # queued → passed skips every step and has no stored scenario.
    assert "cannot move" in _fails(
        runs_harness, "UPDATE runs SET status = 'passed' WHERE id = :id", id=rid
    )
    runs_harness.harness.sql("UPDATE runs SET status = 'compiling' WHERE id = :id", id=rid)
    runs_harness.harness.sql("UPDATE runs SET status = 'simulating' WHERE id = :id", id=rid)
    runs_harness.harness.sql("UPDATE runs SET status = 'evaluating' WHERE id = :id", id=rid)
    # Evaluating → passed needs every scenario stored as passed with its trace.
    assert "needs every scenario" in _fails(
        runs_harness, "UPDATE runs SET status = 'passed' WHERE id = :id", id=rid
    )
    # A pass cannot carry a failure category, and an error must have one.
    assert "failure_category" in _fails(
        runs_harness, "UPDATE runs SET status = 'error' WHERE id = :id", id=rid
    )
    runs_harness.harness.sql(
        "UPDATE runs SET status = 'error', failure_category = 'internal' WHERE id = :id", id=rid
    )
    assert "cannot change" in _fails(
        runs_harness,
        "UPDATE runs SET status = 'queued', failure_category = NULL WHERE id = :id",
        id=rid,
    )


def test_the_service_refuses_illegal_endings(runs_harness: Runs) -> None:
    kernel = runs_harness.harness.app.state.kernel
    service = runs_harness.harness.app.state.modules.runs.runs

    async def finish(status: RunStatus, category: FailureCategory | None) -> None:
        async with kernel.session_factory() as db:
            await service.finish(db, Outbox(), uuid.uuid4(), status, category)

    for status, category in [
        (RunStatus.PASSED, FailureCategory.INTERNAL),
        (RunStatus.ERROR, None),
        (RunStatus.FAILED, FailureCategory.WORKER_LOST),
        (RunStatus.SIMULATING, None),
    ]:
        with pytest.raises(ValueError):
            runs_harness.portal.call(finish, status, category)


def test_committed_cancel_wins_even_after_last_worker_poll(runs_harness: Runs) -> None:
    harness = runs_harness.harness
    user = harness.user("end@example.com")
    rid = runs_harness.new_run(user, GOOD)["id"]
    for stage in ("compiling", "simulating", "evaluating"):
        harness.sql("UPDATE runs SET status = :stage WHERE id = :id", id=rid, stage=stage)
    assert user.post(f"/v1/runs/{rid}/cancel").status_code == 202

    async def late_verdict() -> None:
        service = harness.app.state.modules.runs.runs
        async with harness.app.state.kernel.session_factory.begin() as db:
            assert await service.finish(db, Outbox(), uuid.UUID(rid), RunStatus.PASSED, None)

    runs_harness.portal.call(late_verdict)
    assert user.get(f"/v1/runs/{rid}").json()["status"] == "cancelled"
    assert events_of(runs_harness, rid)[-1].data["status"] == "cancelled"


def test_staff_intake_limits_suspension_and_cancellation(runs_harness: Runs) -> None:
    from ..admin.test_admin import BASE, WHY, operator

    r = runs_harness
    h = r.harness
    user = h.user("qa@example.com")
    staff = operator(h)
    me = h.me(user)
    org = BASE + "/organizations/" + me["active_organization_id"]
    limit = BASE + "/users/" + me["user"]["id"] + "/limits"
    run = r.new_run(user)
    path = BASE + "/runs/" + run["id"]
    assert staff.get(path).json()["status"] == "queued"
    support = operator(h, "support")
    assert support.get(path).status_code == 200
    assert support.post(path + "/cancel", json=WHY).status_code == 403
    before_cancel = len(h.audit_types())
    assert staff.post(path + "/cancel", json=WHY).status_code == 204
    assert h.audit_types()[before_cancel:] == ["admin.run.cancelled"]
    assert (
        h.sql("SELECT metadata->>'reason' FROM audit_events ORDER BY id DESC LIMIT 1")[0][0]
        == WHY["reason"]
    )
    assert staff.get(path).json()["status"] == "cancelled"
    before = user.get("/v1/runs/" + run["id"] + "/report").json()
    assert staff.post(path + "/cancel", json=WHY).status_code == 409
    assert user.get("/v1/runs/" + run["id"] + "/report").json() == before
    assert staff.put(limit, json={**WHY, "key": "runs.daily", "value": 1}).status_code == 204
    body = {"program_id": run["program_id"], "plant_id": "motor-start-stop"}
    assert user.post("/v1/runs", json=body).status_code == 429
    assert staff.put(limit, json={**WHY, "key": "runs.daily", "value": None}).status_code == 204
    switch = BASE + "/switches/runs"
    assert (
        staff.put(switch, json={**WHY, "paused": True, "confirmation": "pause runs"}).status_code
        == 204
    )
    assert user.post("/v1/runs", json=body).json()["error"]["code"] == "runs_paused"
    assert (
        staff.put(switch, json={**WHY, "paused": False, "confirmation": "resume runs"}).status_code
        == 204
    )
    queued = r.create(user, run["program_id"])
    assert staff.post(org + "/suspend", json=WHY).status_code == 204
    assert staff.get(BASE + "/runs/" + queued["id"]).json()["status"] == "cancelled"
    assert user.post("/v1/runs", json=body).json()["error"]["code"] == "organization_suspended"
    assert staff.post(org + "/reactivate", json=WHY).status_code == 204
    running = r.create(user, run["program_id"])
    future = r.start_execute(running["id"])
    r.wait_for(user, running["id"], lambda x: x["status"] == "simulating")
    assert staff.post(BASE + "/runs/" + running["id"] + "/cancel", json=WHY).status_code == 204
    future.result(timeout=30)
    assert staff.get(BASE + "/runs/" + running["id"]).json()["status"] == "cancelled"
    report = user.get("/v1/runs/" + running["id"] + "/report").json()
    assert report["error"] == {"message": "Cancelled by platform staff."}
