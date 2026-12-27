"""runs.v1 (docs/specs/runs.md) without executing: program versions, creation rules, quotas,
idempotency, cancel, tenancy and the usage endpoint."""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from sqlalchemy.engine import Engine

from ...conftest import make_settings
from .conftest import BROKEN, GOOD, Runs, open_runs


def test_program_versions_are_numbered_deduplicated_and_immutable(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    first = ada.post(f"/v1/projects/{project_id}/programs", json={"source": GOOD, "label": "v1"})
    assert first.status_code == 201
    v1 = first.json()
    assert v1["version"] == 1 and v1["origin"] == "manual" and v1["label"] == "v1"
    assert v1["size_bytes"] == len(GOOD.encode()) and v1["source"] == GOOD

    again = ada.post(f"/v1/projects/{project_id}/programs", json={"source": GOOD})
    assert again.status_code == 200 and again.json()["id"] == v1["id"]

    v2 = ada.post(f"/v1/projects/{project_id}/programs", json={"source": BROKEN}).json()
    assert v2["version"] == 2
    listed = ada.get(f"/v1/projects/{project_id}/programs").json()
    assert [p["version"] for p in listed["items"]] == [2, 1]
    assert "source" not in listed["items"][0]
    assert ada.get(f"/v1/programs/{v1['id']}").json()["source"] == GOOD

    # Stored exactly as sent (no trimming), so its hash is the report's hash.
    spaced = ada.post(f"/v1/projects/{project_id}/programs", json={"source": GOOD + "\n\n"}).json()
    assert spaced["version"] == 3 and spaced["source"] == GOOD + "\n\n"

    big = ada.post(f"/v1/projects/{project_id}/programs", json={"source": "x" * (64 * 1024 + 1)})
    assert big.status_code == 413
    assert ada.post(f"/v1/projects/{project_id}/programs", json={"source": ""}).status_code == 422


def test_archived_projects_take_no_programs_or_runs(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    program = runs_harness.program(ada, project_id)
    ada.post(f"/v1/projects/{project_id}/archive")
    saved = ada.post(f"/v1/projects/{project_id}/programs", json={"source": BROKEN})
    assert saved.status_code == 409
    created = ada.post(
        "/v1/runs", json={"program_id": program["id"], "plant_id": "motor-start-stop"}
    )
    assert created.status_code == 409


def test_creating_a_run_needs_a_verified_email_a_program_and_a_plant(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    program = runs_harness.program(ada, project_id)
    unknown_plant = ada.post("/v1/runs", json={"program_id": program["id"], "plant_id": "nope"})
    assert unknown_plant.status_code == 404
    unknown_program = ada.post(
        "/v1/runs", json={"program_id": str(uuid.uuid4()), "plant_id": "motor-start-stop"}
    )
    assert unknown_program.status_code == 404
    bad_seed = ada.post(
        "/v1/runs",
        json={"program_id": program["id"], "plant_id": "motor-start-stop", "seed": -1},
    )
    assert bad_seed.status_code == 422

    eve = runs_harness.harness.user("eve@example.com", verified=False)
    eve_project = runs_harness.project(eve)
    eve_program = runs_harness.program(eve, eve_project)
    refused = eve.post(
        "/v1/runs", json={"program_id": eve_program["id"], "plant_id": "motor-start-stop"}
    )
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "email_not_verified"
    assert runs_harness.recorder.run_ids == []


def test_a_new_run_is_queued_pinned_and_audited(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada)
    assert run["status"] == "queued" and run["mode"] == "manual" and run["seed"] == 0
    assert run["plant_version"].startswith("sha256:")
    assert run["scenarios_total"] == 2 and run["scenarios_done"] == 0
    assert run["time_limit_seconds"] == 60 + 60 + 30 + 2 * (5 + 20)
    assert run["last_event_seq"] == 0 and run["started_at"] is None
    assert "run.created" in runs_harness.harness.audit_types()
    listed = ada.get(f"/v1/projects/{run['project_id']}/runs").json()["items"]
    assert [r["id"] for r in listed] == [run["id"]]
    filtered = ada.get(
        f"/v1/projects/{run['project_id']}/runs", params={"program_id": str(uuid.uuid4())}
    ).json()["items"]
    assert filtered == []
    assert ada.get(f"/v1/runs/{run['id']}/report").status_code == 409


def test_one_run_at_a_time_per_user(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada)
    second = ada.post(
        "/v1/runs", json={"program_id": run["program_id"], "plant_id": "motor-start-stop"}
    )
    assert second.status_code == 429
    error = second.json()["error"]
    assert error["code"] == "rate_limited"
    assert error["details"] == [
        {"quota": "concurrent_runs", "limit": 1, "used": 1, "resets_at": None}
    ]
    assert second.headers["retry-after"] == "10"
    # Cancelling frees the slot.
    assert ada.post(f"/v1/runs/{run['id']}/cancel").status_code == 202
    assert (
        ada.post(
            "/v1/runs", json={"program_id": run["program_id"], "plant_id": "motor-start-stop"}
        ).status_code
        == 202
    )


def test_the_daily_limit_counts_only_accepted_runs(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path
) -> None:
    settings = make_settings(database_url, redis_url, runs_daily_limit=2, runs_concurrent_limit=5)
    with open_runs(db, settings) as runs_harness:
        ada = runs_harness.harness.user("ada@example.com")
        project_id = runs_harness.project(ada)
        program = runs_harness.program(ada, project_id)
        body = {"program_id": program["id"], "plant_id": "motor-start-stop"}
        assert ada.post("/v1/runs", json=body).status_code == 202
        assert ada.post("/v1/runs", json={**body, "plant_id": "nope"}).status_code == 404
        assert ada.post("/v1/runs", json=body).status_code == 202
        third = ada.post("/v1/runs", json=body)
        assert third.status_code == 429
        detail = third.json()["error"]["details"][0]
        assert detail["quota"] == "daily_runs" and detail["limit"] == 2 and detail["used"] == 2
        assert detail["resets_at"].endswith("T00:00:00Z")
        assert int(third.headers["retry-after"]) > 0

        usage = ada.get("/v1/me/usage").json()["runs"]
        assert usage["used_today"] == 2 and usage["daily_limit"] == 2
        assert usage["remaining_today"] == 0 and usage["active"] == 2
        assert usage["concurrent_limit"] == 5

        # A per-user override is read at check time.
        user_id = runs_harness.harness.me(ada)["user"]["id"]
        runs_harness.harness.sql(
            "INSERT INTO usage_limits (id, scope, subject_id, key, value, created_at, updated_at)"
            " VALUES (:id, 'user', :user, 'runs.daily', 3, now(), now())",
            id=str(uuid.uuid4()),
            user=user_id,
        )
        assert ada.post("/v1/runs", json=body).status_code == 202
        assert ada.get("/v1/me/usage").json()["runs"]["daily_limit"] == 3


def test_an_idempotency_key_creates_one_run(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    program = runs_harness.program(ada, project_id)
    body = {"program_id": program["id"], "plant_id": "motor-start-stop"}
    headers = {"Idempotency-Key": "run:abc-12345"}
    first = ada.post("/v1/runs", json=body, headers=headers)
    second = ada.post("/v1/runs", json=body, headers=headers)
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json()
    assert len(runs_harness.recorder.run_ids) == 1

    changed = ada.post("/v1/runs", json={**body, "seed": 7}, headers=headers)
    assert changed.status_code == 409
    invalid = ada.post("/v1/runs", json=body, headers={"Idempotency-Key": "short"})
    assert invalid.status_code == 422
    assert invalid.json()["error"]["details"][0]["location"] == ["header", "Idempotency-Key"]

    # Keys are per user: Bob's identical key is his own.
    bob = runs_harness.harness.user("bob@example.com")
    bob_project = runs_harness.project(bob)
    bob_program = runs_harness.program(bob, bob_project)
    mine = bob.post("/v1/runs", json={**body, "program_id": bob_program["id"]}, headers=headers)
    assert mine.status_code == 202 and mine.json()["id"] != first.json()["id"]


def test_concurrent_duplicates_create_exactly_one_run(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path
) -> None:
    settings = make_settings(database_url, redis_url, runs_concurrent_limit=10)
    with open_runs(db, settings) as runs_harness:
        ada = runs_harness.harness.user("ada@example.com")
        project_id = runs_harness.project(ada)
        program = runs_harness.program(ada, project_id)
        body = {"program_id": program["id"], "plant_id": "motor-start-stop"}

        def post(_: int) -> Any:
            return ada.post("/v1/runs", json=body, headers={"Idempotency-Key": "double-click-1"})

        with ThreadPoolExecutor(max_workers=4) as pool:
            responses = list(pool.map(post, range(4)))
        assert {r.status_code for r in responses} == {202}
        assert len({r.json()["id"] for r in responses}) == 1
        count = runs_harness.harness.sql("SELECT count(*) FROM runs")[0][0]
        assert count == 1


def test_cancelling_a_queued_run_ends_it_at_once(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada)
    cancelled = ada.post(f"/v1/runs/{run['id']}/cancel")
    assert cancelled.status_code == 202
    body = cancelled.json()
    assert body["status"] == "cancelled" and body["failure_category"] == "cancelled"
    assert body["finished_at"] is not None
    assert ada.post(f"/v1/runs/{run['id']}/cancel").status_code == 409
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert report["status"] == "cancelled" and report["error"] == {
        "message": "Cancelled by a member."
    }
    assert all(s["outcome"] == "not_run" for s in report["scenarios"])
    events = runs_harness.harness.sql(
        "SELECT type, data FROM run_events WHERE run_id = :id ORDER BY seq", id=run["id"]
    )
    assert [e.type for e in events] == ["stage_changed", "completed"]
    assert "run.cancelled" in runs_harness.harness.audit_types()

    # The worker drops its message: the run is not queued any more.
    runs_harness.execute(run["id"])
    assert runs_harness.sandboxes.started == []


def test_other_organisations_runs_and_programs_answer_404(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada)
    bob = runs_harness.harness.user("bob@example.com")
    for method, path in [
        ("GET", f"/v1/runs/{run['id']}"),
        ("GET", f"/v1/runs/{run['id']}/report"),
        ("GET", f"/v1/runs/{run['id']}/trace?scenario=short"),
        ("POST", f"/v1/runs/{run['id']}/cancel"),
        ("GET", f"/v1/programs/{run['program_id']}"),
    ]:
        response = bob.request(method, path)
        assert response.status_code == 404, f"{method} {path} answered {response.status_code}"
    stolen = bob.post(
        "/v1/runs", json={"program_id": run["program_id"], "plant_id": "motor-start-stop"}
    )
    assert stolen.status_code == 404
    assert ada.get(f"/v1/runs/{run['id']}").json()["status"] == "queued"


def test_no_route_can_set_an_outcome(runs_harness: Runs) -> None:
    paths: dict[str, dict[str, Any]] = runs_harness.harness.app.openapi()["paths"]
    writes = {
        (method.upper(), path)
        for path, operations in paths.items()
        for method in operations
        if "/runs" in path and method in {"post", "put", "patch", "delete"}
    }
    assert writes == {
        ("POST", "/v1/runs"),
        ("POST", "/v1/runs/{run_id}/cancel"),
        ("POST", "/v1/admin/runs/{run_id}/cancel"),
    }


def test_queue_positions_follow_creation_order(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path
) -> None:
    settings = make_settings(database_url, redis_url, runs_concurrent_limit=10)
    with open_runs(db, settings) as runs_harness:
        ada = runs_harness.harness.user("ada@example.com")
        project_id = runs_harness.project(ada)
        program = runs_harness.program(ada, project_id, BROKEN)
        created = [runs_harness.create(ada, program["id"]) for _ in range(5)]
        assert [r["queue_position"] for r in created] == [1, 2, 3, 4, 5]
        for run_id in list(runs_harness.recorder.run_ids):
            runs_harness.execute(run_id)
        listed = ada.get(f"/v1/projects/{project_id}/runs").json()["items"]
        finished = sorted(listed, key=lambda r: r["finished_at"])
        assert [r["id"] for r in finished] == [r["id"] for r in created]
        assert {r["status"] for r in listed} == {"failed"}
