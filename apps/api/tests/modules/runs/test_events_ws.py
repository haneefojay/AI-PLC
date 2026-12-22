"""run-events.v1 (docs/specs/run-events.md): the WebSocket handshake checks, replay with
``after_seq``, live delivery, and that the live view ends equal to the stored report."""

from __future__ import annotations

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from starlette.websockets import WebSocketDisconnect

from ...conftest import ORIGIN
from .conftest import BAD, GOOD, REPO, Runs


def connect(client: TestClient, path: str, *, origin: str | None = ORIGIN) -> Any:
    headers = {"Origin": origin} if origin else {}
    cookie = "; ".join(f"{name}={value}" for name, value in client.cookies.items())
    if cookie:
        headers["Cookie"] = cookie
    return client.websocket_connect(path, headers=headers)


def receive_all(websocket: Any) -> tuple[list[dict[str, Any]], int]:
    """Every frame until the server closes; returns the frames and the close code."""
    frames: list[dict[str, Any]] = []
    while True:
        try:
            frames.append(websocket.receive_json())
        except WebSocketDisconnect as closed:
            return frames, closed.code


def rejection(client: TestClient, path: str, **kwargs: Any) -> tuple[dict[str, Any], int]:
    with connect(client, path, **kwargs) as websocket:
        frames, code = receive_all(websocket)
    assert len(frames) == 1 and frames[0]["type"] == "error" and "seq" not in frames[0]
    return frames[0]["error"], code


def test_the_handshake_is_checked(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    path = f"/v1/runs/{run['id']}/events"

    error, code = rejection(ada, path, origin="https://evil.example")
    assert code == 4403 and error["code"] == "forbidden"
    no_origin = runs_harness.harness.browser(origin=None)
    no_origin.cookies = ada.cookies
    error, code = rejection(no_origin, path, origin=None)
    assert code == 4403
    anonymous = runs_harness.harness.browser()
    error, code = rejection(anonymous, path)
    assert code == 4401 and error["code"] == "unauthorized"
    error, code = rejection(ada, path + "?after_seq=-1")
    assert code == 4422 and error["code"] == "validation_error"
    error, code = rejection(ada, path + "?after_seq=abc")
    assert code == 4422
    error, code = rejection(ada, "/v1/runs/not-a-uuid/events")
    assert code == 4404
    bob = runs_harness.harness.user("bob@example.com")
    error, code = rejection(bob, path)
    assert code == 4404 and error["code"] == "not_found"


def test_a_finished_run_replays_everything_then_closes(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BAD)
    runs_harness.execute(run["id"])
    with connect(ada, f"/v1/runs/{run['id']}/events") as websocket:
        frames, code = receive_all(websocket)
    assert code == 1000
    assert [f["seq"] for f in frames] == list(range(1, len(frames) + 1))
    assert frames[-1] == {**frames[-1], "type": "completed", "status": "failed"}
    assert all(f["ts"].endswith("Z") for f in frames)

    with connect(ada, f"/v1/runs/{run['id']}/events?after_seq={len(frames) - 3}") as websocket:
        tail, code = receive_all(websocket)
    assert code == 1000 and [f["seq"] for f in tail] == [
        len(frames) - 2,
        len(frames) - 1,
        len(frames),
    ]


def test_finished_cursor_closes_without_repeating_completed(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("cursor@example.com")
    run = runs_harness.new_run(ada, GOOD)
    path = f"/v1/runs/{run['id']}"
    # A caught-up cursor on a queued run must still follow live events.
    with connect(ada, f"{path}/events?after_seq={run['last_event_seq']}") as websocket:
        future = runs_harness.start_execute(run["id"])
        frames, code = receive_all(websocket)
        future.result(timeout=30)
    assert code == 1000 and frames[-1]["type"] == "completed"
    final = frames[-1]["seq"]
    for cursor in (final, final + 1):
        with connect(ada, f"{path}/events?after_seq={cursor}") as websocket:
            # Bound the wait even if a regression leaves the socket following Redis forever.
            frame = websocket.portal.start_task_soon(websocket._send_rx.receive).result(timeout=5)
            assert frame["type"] == "websocket.close" and frame["code"] == 1000


def test_the_live_view_ends_equal_to_the_stored_report(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, BAD)
    with connect(ada, f"/v1/runs/{run['id']}/events") as websocket:
        future = runs_harness.start_execute(run["id"])
        frames, code = receive_all(websocket)
        future.result(timeout=30)
    assert code == 1000
    assert [f["seq"] for f in frames] == list(range(1, len(frames) + 1)), "no gap, no repeat"
    report = ada.get(f"/v1/runs/{run['id']}/report").json()

    live_results = {
        (f["scenario"], f["id"]): (f["status"], f["checks"], f["failures"])
        for f in frames
        if f["type"] == "assertion_result"
    }
    stored_results = {
        (s["id"], a["id"]): (a["status"], a["checks"], a["failures"])
        for s in report["scenarios"]
        for a in s["assertions"]
    }
    assert live_results == stored_results
    finished = {f["scenario"]: f["outcome"] for f in frames if f["type"] == "scenario_finished"}
    assert finished == {s["id"]: s["outcome"] for s in report["scenarios"]}
    completed = frames[-1]
    assert (completed["status"], completed["failure_category"]) == (
        report["status"],
        report["failure_category"],
    )
    started = [f for f in frames if f["type"] == "scenario_started"]
    assert [s["scenario"] for s in started] == ["short", "again"]
    assert started[0]["step_ms"] == 50
    # The live header equals the stored trace's header (run-events.md section 4, F4).
    for frame in started:
        trace = ada.get(f"/v1/runs/{run['id']}/trace?scenario={frame['scenario']}").json()
        stored = [{k: v for k, v in s.items() if k != "values"} for s in trace["signals"]]
        assert frame["signals"] == stored
    validator = Draft202012Validator(
        json.loads((REPO / "schemas" / "run-event.schema.json").read_text(encoding="utf-8"))
    )
    for frame in frames:
        errors = list(validator.iter_errors(frame))  # pyright: ignore[reportUnknownMemberType]
        assert not errors, [e.message for e in errors]


@pytest.mark.parametrize("after", [0, 2])
def test_reconnecting_mid_run_receives_exactly_the_missed_events(
    runs_harness: Runs, after: int
) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    run = runs_harness.new_run(ada, GOOD)
    future = runs_harness.start_execute(run["id"])
    runs_harness.wait_for(ada, run["id"], lambda r: r["last_event_seq"] >= 5)
    with connect(ada, f"/v1/runs/{run['id']}/events?after_seq={after}") as websocket:
        frames, code = receive_all(websocket)
    future.result(timeout=30)
    assert code == 1000
    assert [f["seq"] for f in frames] == list(range(after + 1, after + 1 + len(frames)))
    assert frames[-1]["type"] == "completed"
