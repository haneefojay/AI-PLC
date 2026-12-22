"""Internal values of ladder runs (docs/specs/internal-values.md, ADR-0019): recorded beside the
trace, for display only. Whatever happens to them, the run and its trace are what they were."""

from __future__ import annotations

import hashlib
import json
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from aiplc_core.modules.runs import internals as module
from aiplc_core.modules.runs.internals import InternalsCollector, watch_list
from aiplc_core.modules.runs.limits import MAX_LIVE_VALUES
from aiplc_simulator.driver.protocol import Internals, WatchItem

from .conftest import REPO, Runs

LADDER: dict[str, Any] = json.loads(
    (REPO / "plants/motor-start-stop/golden.ladder.json").read_text("utf-8")
)


def ladder_run(harness: Runs, client: TestClient) -> str:
    project = harness.project(client)
    saved = client.post(
        f"/v1/projects/{project}/programs", json={"source_kind": "ladder", "ladder": LADDER}
    )
    assert saved.status_code == 201, saved.text
    run = harness.create(client, saved.json()["id"])
    harness.execute(run["id"])
    return str(run["id"])


def values(client: TestClient, run_id: str, scenario: str = "short", **headers: str) -> Any:
    return client.get(
        f"/v1/runs/{run_id}/internal-values", params={"scenario": scenario}, headers=headers
    )


def test_a_ladder_run_records_what_the_plc_held_inside(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run_id = ladder_run(runs_harness, ada)
    assert ada.get(f"/v1/runs/{run_id}").json()["status"] == "passed"

    found = values(ada, run_id, **{"Accept-Encoding": "identity"})
    assert found.status_code == 200, found.text
    record = found.json()
    assert (record["version"], record["scenario"]) == (1, "short")
    columns = {v["name"]: v for v in record["values"]}
    # Only what the debug map has: the ladder's other names are "not recorded".
    assert {n: v["type"] for n, v in columns.items()} == {
        "MOTOR": "BOOL",
        "FEEDBACK_TMR.Q": "BOOL",
        "FEEDBACK_TMR.ET": "TIME",
    }
    assert all(len(v["values"]) == len(record["t_ms"]) > 80 for v in columns.values())
    assert set(columns["MOTOR"]["values"]) == {True, False}
    zipped = values(ada, run_id, **{"Accept-Encoding": "gzip"})
    assert zipped.headers["content-encoding"] == "gzip" and zipped.json() == record

    # The trace holds the plant's I/O only, and still matches its hash.
    trace = ada.get(
        f"/v1/runs/{run_id}/trace",
        params={"scenario": "short"},
        headers={"Accept-Encoding": "identity"},
    )
    report = ada.get(f"/v1/runs/{run_id}/report").json()
    assert hashlib.sha256(trace.content).hexdigest() == report["scenarios"][0]["trace_sha256"]
    assert "FEEDBACK_TMR.Q" not in {s["name"] for s in trace.json()["signals"]}

    # Live, at most ten a second.
    rows = runs_harness.harness.sql(
        "SELECT data FROM run_events WHERE run_id = :id AND type = 'internal_sample' ORDER BY seq",
        id=run_id,
    )
    live = [t for r in rows if r.data["scenario"] == "short" for t in r.data["t_ms"]]
    assert 40 <= len(live) <= 51
    assert set(live) <= set(record["t_ms"])


@pytest.mark.parametrize("debug", ["broken", "lies"])
def test_failed_or_wrong_reads_leave_the_run_as_it_is(runs_harness: Runs, debug: str) -> None:
    runs_harness.sandboxes.debug = debug
    ada = runs_harness.harness.user("ada@example.com")
    run_id = ladder_run(runs_harness, ada)
    done = ada.get(f"/v1/runs/{run_id}").json()
    assert (done["status"], done["scenarios_done"]) == ("passed", 2)
    assert values(ada, run_id).status_code == 404


def test_a_record_that_cannot_be_stored_does_not_end_the_run(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refused(*_: object, **__: object) -> bytes:
        return b""  # the table's size rule refuses it

    monkeypatch.setattr(module, "gzip", SimpleNamespace(compress=refused))
    ada = runs_harness.harness.user("ada@example.com")
    run_id = ladder_run(runs_harness, ada)
    assert ada.get(f"/v1/runs/{run_id}").json()["status"] == "passed"
    assert values(ada, run_id).status_code == 404


def test_an_st_run_records_nothing(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada)
    runs_harness.execute(run["id"])
    assert values(ada, run["id"]).status_code == 404


def test_only_the_runs_organisation_reads_its_values(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run_id = ladder_run(runs_harness, ada)
    assert values(runs_harness.harness.user("eve@example.com"), run_id).status_code == 404
    runs_harness.main.cookies.clear()
    assert values(runs_harness.main, run_id).status_code == 401
    assert values(ada, run_id, "nope").status_code == 404
    assert values(ada, run_id, "../x").status_code == 422


# --- the collector -----------------------------------------------------------------------------

WATCH = [
    WatchItem(name="RUN", type="BOOL", array=0, element=0),
    WatchItem(name="C1.CV", type="INT", array=0, element=1),
]


def chunk(t: list[int], run: list[Any], count: list[Any], **more: Any) -> Internals:
    fields = {"scenario": "s", "t_ms": t, "values": {"RUN": run, "C1.CV": count}, **more}
    return Internals.model_validate(fields)


def collector() -> InternalsCollector:
    found = InternalsCollector(WATCH, "s", step_ms=50)
    assert found.add(chunk([5, 55, 108], [True, False, True], [1, 2, 3]), live_every_ms=100) == {
        "scenario": "s",
        "t_ms": [5, 108],
        "values": {"RUN": [True], "C1.CV": [1, 3]},  # what does not change is sent once
    }
    return found


def test_live_events_carry_only_what_changed() -> None:
    found = collector()  # the live view has RUN true and C1.CV 3
    event = found.add(chunk([210, 260, 310], [True, False, True], [3, 4, 5]), live_every_ms=100)
    assert event == {"scenario": "s", "t_ms": [210, 310], "values": {"C1.CV": [3, 5]}}
    event = found.add(chunk([410], [False], [5]), live_every_ms=100)
    assert event == {"scenario": "s", "t_ms": [410], "values": {"RUN": [False]}}
    event = found.add(chunk([510], [False], [5]), live_every_ms=100)
    assert event == {"scenario": "s", "t_ms": [510], "values": {}}


def test_a_large_ladder_sends_only_its_first_values_live() -> None:
    names = [f"M{i}" for i in range(MAX_LIVE_VALUES + 5)]
    watch = [WatchItem(name=n, type="BOOL", array=0, element=i) for i, n in enumerate(names)]
    found = InternalsCollector(watch, "s", step_ms=50)
    message = Internals(scenario="s", t_ms=[5], values={n: [True] for n in names})
    event = found.add(message, live_every_ms=100)
    assert event is not None and list(event["values"]) == names[:MAX_LIVE_VALUES]
    stored = found.text()
    assert stored is not None and len(json.loads(stored)["values"]) == len(names)


def test_the_collector_keeps_every_read_in_order() -> None:
    found = collector()
    found.add(chunk([160], [False], [4]), live_every_ms=100)
    text = found.text()
    assert text is not None
    assert json.loads(text) == {
        "version": 1,
        "scenario": "s",
        "t_ms": [5, 55, 108, 160],
        "values": [
            {"name": "RUN", "type": "BOOL", "values": [True, False, True, False]},
            {"name": "C1.CV", "type": "INT", "values": [1, 2, 3, 4]},
        ],
    }


@pytest.mark.parametrize(
    "bad",
    [
        chunk([200], [True], [1], scenario="other"),
        chunk([200], [True], [1], values={"RUN": [True]}),
        chunk([200], [True], [1], values={"RUN": [True], "C1.CV": [1], "X": [1]}),
        chunk([108], [True], [1]),
        chunk([300, 200], [True, True], [1, 1]),
        chunk([200], [True, True], [1]),
        chunk([200], [1], [1]),
        chunk([200], [True], [False]),
    ],
)
def test_a_record_that_breaks_a_rule_is_dropped_whole(bad: Internals) -> None:
    found = collector()
    assert found.add(bad, live_every_ms=100) is None
    assert found.text() is None
    assert found.add(chunk([400], [True], [1]), live_every_ms=100) is None


def test_a_record_over_the_bound_is_dropped(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(module, "MAX_INTERNAL_CELLS", 7)
    found = collector()
    assert found.add(chunk([200], [True], [1]), live_every_ms=100) is None
    assert found.text() is None


def test_nothing_is_watched_without_a_ladder_or_a_debug_map() -> None:
    assert watch_list(None, {}) == []
    assert watch_list(LADDER, {}) == []
