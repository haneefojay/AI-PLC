"""Long runs on real process times (docs/specs/runs.md section 12, ADR-0020)."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from itertools import pairwise
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.exc import DBAPIError

from aiplc_agent import engine
from aiplc_core.kernel.errors import ValidationFailedError
from aiplc_core.modules import runs

from ...conftest import make_settings
from .conftest import BAD, GOOD, Runs, open_runs, write_rig_plant

RIG = "motor-rig"
OTHER_LOGIC = "PROGRAM Main\n  ;;\nEND_PROGRAM\n"


@pytest.fixture
def rig(db: Engine, database_url: str, redis_url: str, plants_dir: Path) -> Iterator[Runs]:
    write_rig_plant(plants_dir)
    with open_runs(db, make_settings(database_url, redis_url)) as opened:
        yield opened


def post(client: TestClient, program_id: str, plant: str = RIG) -> Any:
    return client.post("/v1/runs", json={"program_id": program_id, "plant_id": plant})


def record(rig: Runs, run_id: str, status: str, category: str | None = None) -> None:
    """Write a verdict without the 10 s that running it takes. Only these tests can: they lift the
    trigger that otherwise wants every scenario and trace."""
    rig.harness.sql("ALTER TABLE runs DISABLE TRIGGER USER")
    rig.harness.sql(
        "UPDATE runs SET status=:status, failure_category=:category, finished_at=now()"
        " WHERE id=:id",
        id=run_id,
        status=status,
        category=category,
    )
    rig.harness.sql("ALTER TABLE runs ENABLE TRIGGER USER")


def verified(rig: Runs, client: TestClient, source: str = GOOD) -> tuple[str, dict[str, Any]]:
    """A project whose program passed on the base plant."""
    project = rig.project(client)
    program = rig.program(client, project, source)
    run = rig.create(client, program["id"])
    record(rig, run["id"], "passed")
    return project, {**program, "run_id": run["id"]}


def test_the_catalogue_marks_the_rig_plant(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    items = ada.get("/v1/plants").json()["items"]
    assert {p["id"]: p["rig_time_of"] for p in items} == {
        "motor-rig": "motor-start-stop",
        "motor-start-stop": None,
    }


def test_the_same_logic_must_have_passed_on_the_base_plant(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    project = rig.project(ada)
    program = rig.program(ada, project)

    def refused(program_id: str) -> None:
        response = post(ada, program_id)
        assert response.status_code == 409, response.text
        error = response.json()["error"]
        assert error["code"] == "conflict"
        assert error["details"] == [
            {"reason": "same_logic_not_passed", "plant_id": "motor-start-stop"}
        ]

    refused(program["id"])  # never verified
    failed = rig.create(ada, rig.program(ada, project, BAD)["id"])
    record(rig, failed["id"], "failed", "assertions_failed")
    refused(program["id"])  # the same logic ran, but it failed

    passed = rig.create(ada, program["id"])
    record(rig, passed["id"], "passed")
    refused(rig.program(ada, project, OTHER_LOGIC)["id"])
    assert post(ada, program["id"]).status_code == 202

    # Another project's pass does not count.
    refused(rig.program(ada, rig.project(ada, "Second"), GOOD)["id"])
    counted = ada.get("/v1/me/usage").json()["runs"]
    assert counted["used_today"] == 3, "a refused run is not counted"


def test_a_pass_on_an_older_version_of_the_base_plant_does_not_count(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path
) -> None:
    settings = make_settings(database_url, redis_url)
    write_rig_plant(plants_dir)
    with open_runs(db, settings) as before:
        ada = before.harness.user("ada@example.com")
        _, program = verified(before, ada)
        cookies = dict(ada.cookies)
    for path in plants_dir.glob("*/plant.yaml"):
        path.write_text(path.read_text().replace("Start, then stop.", "Start, wait, then stop."))
    with open_runs(db, settings) as after:
        after.main.cookies.update(cookies)
        assert post(after.main, program["id"]).status_code == 409


def test_a_long_run_passes_shortest_scenario_first(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    _, program = verified(rig, ada)
    run = post(ada, program["id"]).json()
    assert run["lane"] == "long" and run["estimated_seconds_left"] is None

    running = rig.start_execute(run["id"])
    seen = rig.wait_for(ada, run["id"], lambda r: r["current_scenario"] == "short")
    assert 0 < seen["estimated_seconds_left"] <= 11
    running.result(timeout=60)

    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert (done["status"], done["scenarios_done"]) == ("passed", 2)
    assert done["estimated_seconds_left"] is None
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert [s["id"] for s in report["scenarios"]] == ["again", "short"]
    assert report["provenance"]["same_logic_as"] == {
        "program_id": program["id"],
        "version": program["version"],
        "run_id": program["run_id"],
    }
    samples = rig.harness.sql(
        "SELECT data FROM run_events WHERE run_id = :id AND type = 'io_sample'", id=run["id"]
    )
    times = [t for row in samples for t in row.data["t_ms"] if row.data["scenario"] == "short"]
    assert {b - a for a, b in pairwise(times)} == {1000}


def test_a_long_run_stops_at_its_first_failure(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    project, _ = verified(rig, ada)
    run = post(ada, rig.program(ada, project, BAD)["id"]).json()  # the same logic, a new comment
    rig.execute(run["id"])

    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert (done["status"], done["failure_category"]) == ("failed", "assertions_failed")
    assert (done["scenarios_done"], done["scenarios_total"]) == (1, 2)
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert [(s["id"], s["outcome"]) for s in report["scenarios"]] == [
        ("again", "failed"),
        ("short", "not_run"),
    ]
    assert ada.get(f"/v1/runs/{run['id']}/trace?scenario=again").status_code == 200
    assert ada.get(f"/v1/runs/{run['id']}/trace?scenario=short").status_code == 404
    assert rig.sandboxes.started[-1].torn_down


def test_a_long_run_never_holds_up_the_others(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    _, program = verified(rig, ada)
    long = post(ada, program["id"]).json()

    again = post(ada, program["id"])
    assert again.status_code == 429
    assert again.json()["error"]["details"][0]["quota"] == "concurrent_long_runs"

    normal = rig.create(ada, program["id"])  # its own limit, and first in its own lane
    assert normal["queue_position"] == 1
    usage = ada.get("/v1/me/usage").json()["runs"]
    assert (usage["active"], usage["long_active"], usage["long_concurrent_limit"]) == (1, 1, 1)
    rig.execute(normal["id"])
    assert ada.get(f"/v1/runs/{normal['id']}").json()["status"] == "passed"
    assert ada.get(f"/v1/runs/{long['id']}").json()["status"] == "queued"
    assert ada.post(f"/v1/runs/{long['id']}/cancel").status_code == 202


def test_each_lane_has_its_own_job(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    _, program = verified(rig, ada)
    kernel, service = rig.harness.app.state.kernel, rig.harness.app.state.modules.runs.runs
    sent: list[tuple[str, dict[str, str]]] = []

    async def enqueue(job: str, payload: dict[str, str]) -> None:
        sent.append((job, payload))

    long, normal = post(ada, program["id"]).json(), rig.create(ada, program["id"])
    rig.harness.sql("UPDATE runs SET enqueued_at = now() - interval '1 hour' WHERE status='queued'")
    rig.portal.call(runs.maintenance.sweep_queued, kernel.session_factory, service, enqueue)
    assert sorted(sent, key=str) == sorted(
        [
            ("runs.execute", {"run_id": normal["id"]}),
            ("runs.execute_long", {"run_id": long["id"]}),
        ],
        key=str,
    )


def test_the_database_lets_only_a_long_run_end_early(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    project, _ = verified(rig, ada)
    run = post(ada, rig.program(ada, project, BAD)["id"]).json()
    rig.execute(run["id"])
    copy = """
        INSERT INTO runs SELECT (jsonb_populate_record(r, to_jsonb(r) || jsonb_build_object(
            'id', CAST(:copy AS text), 'status', 'evaluating', 'failure_category', NULL,
            'finished_at', NULL, 'lane', CAST(:lane AS text)))).*
        FROM runs AS r WHERE id = :id
    """
    for lane in ("long", "standard"):
        copied = str(uuid.uuid4())
        rig.harness.sql(copy, lane=lane, id=run["id"], copy=copied)
        with pytest.raises(DBAPIError):  # no stored scenario at all
            rig.harness.sql(
                "UPDATE runs SET status='failed', failure_category='assertions_failed',"
                " finished_at=now() WHERE id=:copy",
                copy=copied,
            )
    with pytest.raises(DBAPIError):
        rig.harness.sql("UPDATE runs SET lane='standard' WHERE id=:id", id=run["id"])


def test_the_agent_and_the_specification_refuse_the_rig_plant(rig: Runs) -> None:
    ada = rig.harness.user("ada@example.com")
    with pytest.raises(ValidationFailedError, match="real process times"):
        rig.harness.app.state.modules.agent.pinned(RIG)
    project = rig.project(ada)
    response = ada.patch(
        f"/v1/projects/{project}/spec",
        json={"draft": engine.EXAMPLE, "plant_id": RIG, "revision": 0},
    )
    assert response.status_code == 422, response.text
