"""plants.v1 and trace.v1 (docs/specs/plants.md) through the HTTP layer, on the reference plants."""

from __future__ import annotations

from functools import cache

from fastapi.testclient import TestClient

from aiplc_api.main import create_app
from aiplc_core.kernel.config import Settings


@cache
def client() -> TestClient:
    return TestClient(create_app(Settings(_env_file=None)))  # type: ignore[call-arg]


def test_catalogue_lists_the_reference_plants() -> None:
    response = client().get("/v1/plants")
    assert response.status_code == 200
    body = response.json()
    assert body["next_cursor"] is None
    by_id = {item["id"]: item for item in body["items"]}
    assert set(by_id) == {"motor-start-stop", "tank-fill-drain"}
    tank = by_id["tank-fill-drain"]
    assert tank["version"].startswith("sha256:")
    assert tank["io_count"] == 10
    assert [s["id"] for s in tank["scenarios"]] == [
        "normal",
        "stuck-high-switch",
        "sensor-failure",
        "estop-mid-fill",
    ]


def test_detail_carries_the_definition_and_fixed_safety_rules() -> None:
    response = client().get("/v1/plants/tank-fill-drain")
    assert response.status_code == 200
    body = response.json()
    assert response.headers["etag"] == f'"{body["version"]}"'
    definition = body["definition"]
    assert definition["id"] == "tank-fill-drain"
    # The I/O map keeps the plant format's field names (``class``, not the Python name).
    alarm = next(point for point in definition["io"] if point["tag"] == "ALARM")
    assert alarm["class"] == "indicator"
    assert (alarm["table"], alarm["iec_location"]) == ("coils", "%QX0.2")
    assert {a["id"] for a in definition["assertions"]} >= {"A1", "A2"}
    rules = {rule["id"]: rule for rule in body["safety_rules"]}
    assert list(rules) == ["SR-ESTOP", "SR-INTERLOCK-1", "SR-STARTUP"]
    assert all(rule["fixed"] is True for rule in rules.values())
    estop = rules["SR-ESTOP"]["expressions"]
    assert len(estop) == len(definition["scenarios"])
    assert estop[0]["expression"] == "after(not ESTOP, within: 150ms) not INLET and not DRAIN"


def test_detail_honours_if_none_match() -> None:
    etag = client().get("/v1/plants/motor-start-stop").headers["etag"]
    response = client().get("/v1/plants/motor-start-stop", headers={"If-None-Match": etag})
    assert response.status_code == 304
    assert response.headers["etag"] == etag
    stale = client().get("/v1/plants/motor-start-stop", headers={"If-None-Match": '"sha256:0"'})
    assert stale.status_code == 200


def test_reference_trace_is_served() -> None:
    response = client().get("/v1/plants/motor-start-stop/reference-trace?scenario=normal")
    assert response.status_code == 200
    trace = response.json()
    assert trace["version"] == 1
    assert trace["scenario"] == "normal"
    assert trace["outcome"] == "passed"
    assert trace["plant"]["id"] == "motor-start-stop"
    assert len(trace["t_ms"]) == len(trace["signals"][0]["values"])


def _assert_not_found(path: str) -> None:
    response = client().get(path)
    assert response.status_code == 404
    error = response.json()["error"]
    assert error["code"] == "not_found"
    assert error["message"]


def test_unknown_plant_scenario_and_missing_query() -> None:
    _assert_not_found("/v1/plants/no-such-plant")
    _assert_not_found("/v1/plants/no-such-plant/reference-trace?scenario=normal")
    _assert_not_found("/v1/plants/motor-start-stop/reference-trace?scenario=no-such-scenario")
    response = client().get("/v1/plants/motor-start-stop/reference-trace")
    assert response.status_code == 422
