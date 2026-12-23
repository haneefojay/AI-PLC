"""Deploying, stopping and clearing at the rig (deploy-protocol.md §3, §5 and §6)."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from aiplc_core.modules.deployments import site
from aiplc_plc.runtime import RuntimeState

from ..identity.test_auth import make_stale
from .conftest import OTHER, SOURCE, Rig


@pytest.fixture
def bench(rig: Rig) -> tuple[TestClient, str]:
    ada = rig.owner()
    return ada, str(rig.target(ada)["id"])


def approved(rig: Rig, ada: TestClient, target: str, source: str = SOURCE) -> dict[str, Any]:
    deployment = rig.request(ada, rig.passed_run(ada, source)["id"], target)
    return rig.approve(ada, deployment["id"])


def types(rig: Rig, ada: TestClient, deployment_id: str) -> list[str]:
    found = rig.get(ada, deployment_id)["history"]
    return [entry["type"].removeprefix("deployment.") for entry in found]


def test_an_approved_program_is_loaded_and_confirmed(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    rig.tick()
    assert rig.runtime.log == [], "nothing happens without an approval"
    asked = rig.request(ada, rig.passed_run(ada)["id"], target)
    rig.ticks()
    assert rig.runtime.log == []
    rig.approve(ada, asked["id"])
    rig.tick()
    found = rig.get(ada, asked["id"])
    assert (found["status"], found["cleared"]) == ("running", False)
    assert found["started_at"] is not None
    assert rig.runtime.log == ["upload", "start"]
    assert rig.runtime.devices[0]["config"]["port"] == 5020
    assert types(rig, ada, asked["id"]) == ["requested", "approved", "running"]
    rig.ticks()
    assert rig.runtime.log == ["upload", "start"], "it is deployed once"


def test_replacing_needs_its_own_approval_and_names_the_old_program(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    old = rig.running(ada, target)
    asked = rig.request(ada, rig.passed_run(ada, OTHER)["id"], target)
    rig.ticks()
    assert rig.get(ada, old["id"])["status"] == "running"
    review = rig.review(ada, asked["id"])
    assert review["replaces"]["id"] == old["id"]
    assert review["replaces"]["program_name"] == "motor_control"
    assert rig.send_approval(ada, review).json()["replaces"] == old["id"]
    rig.tick()
    before = rig.get(ada, old["id"])
    assert (before["status"], before["stop_reason"]) == ("stopped", "replaced")
    assert before["cleared"] is True
    assert rig.get(ada, asked["id"])["status"] == "running"
    assert rig.runtime.log == ["upload", "start", "stop", "upload", "start"]
    assert types(rig, ada, old["id"])[-1] == "replaced"


def test_an_approval_is_void_when_the_running_program_changed_since_the_review(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    old = rig.running(ada, target)
    asked = rig.request(ada, rig.passed_run(ada, OTHER)["id"], target)
    review = rig.review(ada, asked["id"])
    rig.stop(ada, old["id"])
    rig.ticks()
    response = rig.send_approval(ada, review)
    assert response.json()["error"]["code"] == "approval_changed"


def test_any_member_stops_from_anywhere_without_a_code(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    running = rig.running(ada, target)
    bob = rig.member(ada, "bob@example.com")
    make_stale(rig.harness)
    away = rig.at(bob, ("203.0.113.9", 50000))
    stopping = rig.stop(away, running["id"])
    assert (stopping["status"], stopping["stop_state"]) == ("running", "requested")
    rig.tick()
    found = rig.get(ada, running["id"])
    assert (found["status"], found["stop_reason"]) == ("stopped", "member")
    assert found["stopped_by"]["display_name"] == "Bob"
    assert rig.runtime.state is RuntimeState.STOPPED
    assert found["cleared"] is False, "a power cut would bring it back"
    rig.tick()
    assert rig.get(ada, running["id"])["cleared"] is True
    assert rig.runtime.log == ["upload", "start", "stop", "clear"], "nothing is started"
    assert rig.runtime.devices == []
    assert types(rig, ada, running["id"])[-2:] == ["stop_requested", "stopped"]
    assert rig.stop(away, running["id"])["status"] == "stopped", "stopping twice is fine"
    rig.ticks()
    assert rig.runtime.log[-1] == "clear"


def test_a_stop_withdraws_what_has_not_started(rig: Rig, bench: tuple[TestClient, str]) -> None:
    ada, target = bench
    asked = rig.request(ada, rig.passed_run(ada)["id"], target)
    gone = rig.stop(ada, asked["id"])
    assert (gone["status"], gone["stop_reason"], gone["cleared"]) == ("stopped", "withdrawn", True)
    waiting = approved(rig, ada, target)
    assert rig.stop(ada, waiting["id"])["stop_reason"] == "withdrawn"
    rig.ticks()
    assert rig.runtime.log == []


def test_a_stop_takes_the_waiting_replacement_with_it(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    running = rig.running(ada, target)
    waiting = approved(rig, ada, target, OTHER)
    rig.stop(ada, running["id"])
    rig.ticks()
    assert rig.get(ada, waiting["id"])["stop_reason"] == "withdrawn"
    assert rig.runtime.log == ["upload", "start", "stop", "clear"]


def test_a_stop_during_the_build(rig: Rig, bench: tuple[TestClient, str]) -> None:
    ada, target = bench
    old = rig.running(ada, target)
    waiting = approved(rig, ada, target, OTHER)

    async def events() -> tuple[asyncio.Event, asyncio.Event]:
        return asyncio.Event(), asyncio.Event()

    rig.runtime.building, rig.runtime.finish_build = rig.portal.call(events)
    step = rig.portal.start_task_soon(rig.worker.tick)
    rig.portal.call(rig.runtime.building.wait)
    assert rig.stop(ada, waiting["id"])["status"] == "deploying"
    for _ in range(100):
        if rig.get(ada, waiting["id"])["status"] == "stopped":
            break
        rig.portal.call(asyncio.sleep, 0.02)
    assert rig.get(ada, waiting["id"])["status"] == "stopped", "it did not wait for the build"
    rig.portal.call(rig.runtime.finish_build.set)
    step.result(timeout=10)
    rig.runtime.building = None
    rig.tick()
    assert rig.runtime.log == ["upload", "start", "stop", "upload", "clear"], "never started"
    assert rig.get(ada, old["id"])["stop_reason"] == "replaced"
    assert rig.get(ada, waiting["id"])["cleared"] is True


def test_a_stop_that_is_not_confirmed_says_so_and_goes_on(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    running = rig.running(ada, target)
    rig.runtime.stuck = True
    rig.stop(ada, running["id"])
    rig.tick()
    found = rig.get(ada, running["id"])
    assert (found["status"], found["stop_state"]) == ("running", "requested")
    rig.harness.sql(
        "UPDATE deployments SET stop_requested_at = now() - interval '11 seconds' WHERE id = :id",
        id=running["id"],
    )
    assert rig.get(ada, running["id"])["stop_state"] == "unconfirmed"
    rig.runtime.stuck = False
    rig.tick()
    assert rig.get(ada, running["id"])["status"] == "stopped"


def test_a_crashed_program_is_overwritten(rig: Rig, bench: tuple[TestClient, str]) -> None:
    ada, target = bench
    running = rig.running(ada, target)
    rig.runtime.crashed, rig.runtime.state = True, RuntimeState.ERROR
    rig.stop(ada, running["id"])
    rig.ticks(2)
    assert rig.get(ada, running["id"])["status"] == "stopped"
    assert "clear" in rig.runtime.log and rig.runtime.devices == []
    rig.ticks()
    assert rig.runtime.state is RuntimeState.STOPPED


@pytest.mark.parametrize(
    ("broken", "failure"),
    [
        ({"unreachable": True}, "runtime_unreachable"),
        ({"runtime_version": "v4.5.0"}, "toolchain_changed"),
        ({"stuck": True}, "stop_failed"),
        ({"build_fails": True}, "build_failed"),
        ({"start_fails": True}, "start_failed"),
        ({"runs_other": True}, "start_failed"),
    ],
)
def test_what_goes_wrong_is_named(
    rig: Rig, bench: tuple[TestClient, str], broken: dict[str, Any], failure: str
) -> None:
    ada, target = bench
    old = rig.running(ada, target)
    waiting = approved(rig, ada, target, OTHER)
    for name, value in broken.items():
        setattr(rig.runtime, name, value)
    rig.tick()
    found = rig.get(ada, waiting["id"])
    assert (found["status"], found["failure"]) == ("failed", failure)
    assert types(rig, ada, waiting["id"])[-1] == "failed"
    before = rig.get(ada, old["id"])
    if failure in ("runtime_unreachable", "toolchain_changed"):
        assert before["status"] == "running", "nothing was touched"
        assert rig.runtime.state is RuntimeState.RUNNING
        return
    if failure == "stop_failed":
        assert before["stop_state"] == "requested", "it goes on trying"
    for name in broken:
        setattr(rig.runtime, name, False)
    rig.ticks()
    assert rig.get(ada, old["id"])["status"] == "stopped"
    assert rig.runtime.state is RuntimeState.STOPPED, "the old program is not started again"
    assert rig.get(ada, waiting["id"])["cleared"] is True


def test_a_run_that_no_longer_counts_is_not_deployed(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    waiting = approved(rig, ada, target)
    rig.verdict(waiting["run_id"], "failed")
    rig.tick()
    found = rig.get(ada, waiting["id"])
    assert (found["status"], found["failure"]) == ("failed", "approval_outdated")
    assert rig.runtime.log == []


def test_a_program_that_was_changed_in_the_database_is_not_deployed(
    rig: Rig, bench: tuple[TestClient, str]
) -> None:
    ada, target = bench
    waiting = approved(rig, ada, target)
    rig.harness.sql("ALTER TABLE program_versions DISABLE TRIGGER USER")
    rig.harness.sql("UPDATE program_versions SET source = replace(source, 'AND', 'OR ')")
    rig.harness.sql("ALTER TABLE program_versions ENABLE TRIGGER USER")
    rig.tick()
    assert rig.get(ada, waiting["id"])["failure"] == "program_changed"
    assert rig.runtime.log == []


def test_a_lost_worker_leaves_the_rig_stopped(rig: Rig, bench: tuple[TestClient, str]) -> None:
    ada, target = bench
    waiting = approved(rig, ada, target)
    rig.harness.sql("UPDATE deployments SET status = 'deploying'")
    rig.harness.sql("UPDATE deployments SET on_runtime = true")
    rig.runtime.state = RuntimeState.RUNNING  # it had started the program
    rig.portal.call(rig.worker.recover)
    assert rig.get(ada, waiting["id"])["failure"] == "worker_lost"
    rig.tick()
    assert rig.runtime.state is RuntimeState.STOPPED
    assert rig.runtime.log == ["stop", "clear"]
    rig.portal.call(rig.worker.recover)
    assert types(rig, ada, waiting["id"]) == ["requested", "approved", "failed"]


def test_old_requests_expire(rig: Rig, bench: tuple[TestClient, str]) -> None:
    ada, target = bench
    asked = rig.request(ada, rig.passed_run(ada)["id"], target)
    rig.harness.sql("ALTER TABLE deployments DISABLE TRIGGER USER")
    rig.harness.sql("UPDATE deployments SET expires_at = now()")
    rig.harness.sql("ALTER TABLE deployments ENABLE TRIGGER USER")
    rig.tick()
    rows = rig.harness.sql("SELECT status FROM deployments")
    assert [row[0] for row in rows] == ["expired"]
    assert types(rig, ada, asked["id"])[-1] == "expired"


def test_the_target_status(rig: Rig, bench: tuple[TestClient, str]) -> None:
    ada, target = bench

    def status(*, refresh: bool = True) -> tuple[Any, ...]:
        if refresh:
            rig.portal.call(rig.worker.refresh_status)
        body = ada.get(f"/v1/targets/{target}/status").json()
        assert body["board_type"] == "simulated"
        return body["runtime"], body["program"], body["board"], body["stale"]

    assert status(refresh=False) == (None, "unknown", "unknown", True)
    assert status() == ("stopped", "cleared", "unknown", False)
    running = rig.running(ada, target)
    assert status() == ("running", "deployed", "ok", False)
    rig.runtime.board_answers = False
    assert status() == ("running", "deployed", "no_signal", False)
    rig.runtime.runs_other = True
    assert status() == ("running", "other", "unknown", False)
    rig.runtime.runs_other = False
    rig.runtime.state = RuntimeState.ERROR
    assert status() == ("fault", "unknown", "unknown", False)
    rig.runtime.unreachable = True
    assert status() == ("unreachable", "unknown", "unknown", False)
    rig.runtime.unreachable, rig.runtime.state = False, RuntimeState.RUNNING
    rig.stop(ada, running["id"])
    rig.tick()
    assert status()[:2] == ("stopped", "unknown")
    rig.tick()
    assert status()[:2] == ("stopped", "cleared")
    rig.harness.sql("UPDATE target_states SET checked_at = now() - interval '21 seconds'")
    assert status(refresh=False)[3] is True


def test_the_worker_outlives_a_lost_database_connection(
    rig: Rig, bench: tuple[TestClient, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    ada, target = bench
    running = rig.running(ada, target)
    monkeypatch.setattr(site, "RECONNECT_SECONDS", 0.05)
    serving = rig.portal.start_task_soon(rig.worker.serve)

    def lock_holders() -> list[int]:
        return [
            row[0]
            for row in rig.harness.sql(
                "SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND granted AND database ="
                " (SELECT oid FROM pg_database WHERE datname = current_database())"
            )
        ]

    def wait(done: Callable[[], bool]) -> None:
        deadline = time.monotonic() + 15
        while not done():
            assert time.monotonic() < deadline and not serving.done()
            time.sleep(0.02)

    wait(lambda: len(lock_holders()) == 1)
    first = lock_holders()[0]
    rig.harness.sql("SELECT pg_terminate_backend(:pid)", pid=first)
    wait(lambda: lock_holders() not in ([], [first]))
    rig.stop(ada, running["id"])
    wait(lambda: bool(rig.get(ada, running["id"])["cleared"]))
    assert rig.get(ada, running["id"])["status"] == "stopped"
    serving.cancel()
    rig.portal.call(rig.worker.release)
