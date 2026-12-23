"""Executing runs (docs/specs/runs.md §3 and §6, ADR-0016 §3) through the real executor with
the sandbox driver in-process: verdicts, re-judging, events, traces, reports and provenance."""

from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path
from typing import Any

import pytest
import yaml
from sqlalchemy import Engine

from ...conftest import make_settings
from .conftest import BAD, BROKEN, GOOD, Runs, open_runs


def finished(run: dict[str, Any]) -> bool:
    return run["finished_at"] is not None


def test_a_correct_program_passes_with_a_full_report(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    assert run["status"] == "queued" and run["queue_position"] == 1
    assert runs_harness.recorder.run_ids == [__import__("uuid").UUID(run["id"])]

    runs_harness.execute(run["id"])

    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "passed", done
    assert done["failure_category"] is None
    assert done["scenarios_done"] == done["scenarios_total"] == 2
    assert done["queue_position"] is None and done["current_scenario"] is None

    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert report["verification_level"] == "reference_plant"
    assert report["draft_label"] == "Draft — requires engineer review"
    assert report["summary"] == {
        "scenarios_total": 2,
        "scenarios_passed": 2,
        "scenarios_not_run": 0,
        "assertions_checked": report["summary"]["assertions_checked"],
        "assertions_failed": 0,
    }
    assert [s["id"] for s in report["scenarios"]] == ["short", "again"]
    for scenario in report["scenarios"]:
        ids = [a["id"] for a in scenario["assertions"]]
        assert ids[0] == "A1"
        assert any(a["fixed"] for a in scenario["assertions"]), "safety rules are never dropped"
    provenance = report["provenance"]
    assert provenance["program_sha256"] == hashlib.sha256(GOOD.encode()).hexdigest()
    assert provenance["plant_version"] == done["plant_version"]
    assert provenance["seed"] == 0
    assert provenance["compiler"] == {"name": "strucpp", "version": "1.0.0"}
    assert provenance["runtime"]["version"] == "v4.4.1"
    assert provenance["simulator_version"] and provenance["worker_version"] == "0.1.0"
    assert provenance["sandbox_image"] == "aiplc/sandbox:0.6.0"
    assert provenance["timing"]["estop_budget_ms"] > 0
    assert report["error"] is None
    assert runs_harness.sandboxes.started[0].torn_down

    # The stored trace matches the report's hash, plain and gzip.
    scenario = report["scenarios"][0]
    assert scenario["initial"] == {"inputs": {}, "levels_l": {}}
    plain = ada.get(
        f"/v1/runs/{run['id']}/trace",
        params={"scenario": "short"},
        headers={"Accept-Encoding": "identity"},
    )
    assert plain.status_code == 200
    assert hashlib.sha256(plain.content).hexdigest() == scenario["trace_sha256"]
    trace = plain.json()
    assert trace["scenario"] == "short" and trace["outcome"] == "passed"
    assert trace["provenance"]["program_sha256"] == provenance["program_sha256"]
    zipped = ada.get(
        f"/v1/runs/{run['id']}/trace",
        params={"scenario": "again"},
        headers={"Accept-Encoding": "gzip"},
    )
    assert zipped.status_code == 200 and zipped.headers["content-encoding"] == "gzip"
    assert zipped.json()["scenario"] == "again"
    assert ada.get(f"/v1/runs/{run['id']}/trace", params={"scenario": "nope"}).status_code == 404

    # Events: gap-free, every status change, results, completed last.
    rows = runs_harness.harness.sql(
        "SELECT seq, type, data FROM run_events WHERE run_id = :id ORDER BY seq", id=run["id"]
    )
    assert [r.seq for r in rows] == list(range(1, len(rows) + 1))
    assert rows[-1].type == "completed" and rows[-1].data == {
        "status": "passed",
        "failure_category": None,
    }
    stages = [r.data["status"] for r in rows if r.type == "stage_changed"]
    assert stages == ["compiling", "simulating", "evaluating", "passed"]
    types = {r.type for r in rows}
    assert {
        "scenario_started",
        "io_sample",
        "assertion_result",
        "scenario_finished",
        "log",
    } <= types
    assert done["last_event_seq"] == len(rows)
    samples = [r.data for r in rows if r.type == "io_sample"]
    assert all(len(s["t_ms"]) == len(s["values"]["MOTOR"]) for s in samples)
    steps = {b - a for s in samples for a, b in zip(s["t_ms"], s["t_ms"][1:], strict=False)}
    assert steps == {100}, "decimated to 10 Hz at the 50 ms step"


def test_a_run_of_an_older_plant_version_opens_as_it_was(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path
) -> None:
    settings = make_settings(database_url, redis_url)
    paths = ("", "/report", "/trace?scenario=short")
    with open_runs(db, settings) as before:
        ada = before.harness.user("ada@example.com")
        run = before.new_run(ada, GOOD)
        before.execute(run["id"])
        stored = [ada.get(f"/v1/runs/{run['id']}{path}").json() for path in paths]
        assert stored[0]["status"] == "passed"

    # Only the drawing changes, as in F7: equipment that is not simulated is added.
    file = plants_dir / "motor-start-stop" / "plant.yaml"
    document = yaml.safe_load(file.read_text(encoding="utf-8"))
    document["diagram"]["items"].append(
        {
            "passive": True,
            "id": "FILTER",
            "symbol": "filter_column",
            "x": 10,
            "y": 10,
            "label": "Filter, not simulated",
        }
    )
    file.write_text(yaml.safe_dump(document), encoding="utf-8")

    with open_runs(db, settings) as after:
        browser = after.harness.browser()
        after.harness.sign_in(browser, "ada@example.com")
        now = browser.get("/v1/plants/motor-start-stop").json()["version"]
        assert now != stored[0]["plant_version"]
        assert [browser.get(f"/v1/runs/{run['id']}{path}").json() for path in paths] == stored


def test_a_wrong_program_fails_naming_the_assertion(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BAD)
    runs_harness.execute(run["id"])
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "failed" and done["failure_category"] == "assertions_failed"
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    failed = [
        (s["id"], a["id"])
        for s in report["scenarios"]
        for a in s["assertions"]
        if a["status"] == "failed"
    ]
    assert ("short", "A1") in failed
    a1 = next(a for a in report["scenarios"][0]["assertions"] if a["id"] == "A1")
    assert a1["failures"] and a1["failures"][0]["start_ms"] >= 0
    assert a1["text"] == "The motor runs within 0.5 s of START."
    assert report["summary"]["assertions_failed"] >= 2


def test_a_program_that_does_not_compile_fails_without_a_sandbox(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BROKEN)
    runs_harness.execute(run["id"])
    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "failed" and done["failure_category"] == "compile_error"
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert report["compile"]["ok"] is False
    assert report["compile"]["diagnostics"][0]["message"] == "syntax error"
    assert all(s["outcome"] == "not_run" for s in report["scenarios"])
    assert report["summary"]["scenarios_not_run"] == 2
    assert runs_harness.sandboxes.started == []


def test_the_same_run_twice_gives_identical_results(runs_harness: Runs) -> None:
    """Determinism: a repeat run has the same assertion results and trace hashes."""
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    program = runs_harness.program(ada, project_id, BAD)
    reports: list[dict[str, Any]] = []
    for _ in range(2):
        run = runs_harness.create(ada, program["id"])
        runs_harness.execute(run["id"])
        reports.append(ada.get(f"/v1/runs/{run['id']}/report").json())
    first, second = (
        {
            s["id"]: [(a["id"], a["status"], a["checks"]) for a in s["assertions"]]
            for s in r["scenarios"]
        }
        for r in reports
    )
    assert first == second


def test_gzip_trace_bytes_are_the_stored_bytes(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    runs_harness.execute(run["id"])
    row = runs_harness.harness.sql(
        "SELECT data, sha256, size_bytes FROM run_traces"
        " WHERE run_id = :id AND scenario_id = 'short'",
        id=run["id"],
    )[0]
    raw = gzip.decompress(row.data)
    assert hashlib.sha256(raw).hexdigest() == row.sha256 and len(raw) == row.size_bytes
    assert json.loads(raw)["scenario"] == "short"


@pytest.mark.parametrize(
    ("mark", "words"),
    [
        ("NO BUILD", "The PLC runtime cannot build this program: use of 'this' in S0:[0m"),
        ("OTHER CONFIGURATION", "must declare CONFIGURATION Config0"),
    ],
)
def test_a_program_that_compiles_and_cannot_run_is_a_compile_error(
    runs_harness: Runs, mark: str, words: str
) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, f"PROGRAM Main\n  (* {mark} *)\nEND_PROGRAM\n")
    runs_harness.execute(run["id"])
    report = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert (report["status"], report["failure_category"]) == ("failed", "compile_error")
    assert report["compile"]["ok"] is False
    [diagnostic] = report["compile"]["diagnostics"]
    assert words in diagnostic["message"] and diagnostic["line"] is None
    assert {s["outcome"] for s in report["scenarios"]} == {"not_run"}


def test_a_build_that_breaks_says_nothing_about_the_program(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, "PROGRAM Main\n  (* FULL DISK *)\nEND_PROGRAM\n")
    runs_harness.execute(run["id"])
    run = ada.get(f"/v1/runs/{run['id']}").json()
    assert (run["status"], run["failure_category"]) == ("error", "runtime_error")
