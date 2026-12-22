"""ladder.v1 (docs/specs/ladder-model.md section 5) through the HTTP layer."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from aiplc_ladder import compile_ladder, parse_ladder

from ...conftest import Harness

ROOT = Path(__file__).parents[5]
EXAMPLES = ROOT / "schemas/examples"


def example(name: str) -> dict[str, Any]:
    document: dict[str, Any] = json.loads((EXAMPLES / name).read_text())
    return document


@pytest.fixture
def ada(harness: Harness) -> TestClient:
    return harness.user("ada@example.com")


@pytest.mark.parametrize("name", ["valid-batch-mixer.json", "valid-every-element.json"])
def test_valid_ladders_validate_and_compile(ada: TestClient, name: str) -> None:
    ladder = example(f"ladder/{name}")
    answer = ada.post("/v1/ladder/validate", json={"ladder": ladder})
    assert answer.status_code == 200, answer.text
    assert answer.json() == {"valid": True, "problems": []}

    compiled = ada.post("/v1/ladder/compile", json={"ladder": ladder})
    assert compiled.status_code == 200, compiled.text
    out = compiled.json()
    expected = compile_ladder(parse_ladder(ladder))
    assert out["source"] == expected.source
    assert out["sha256"] == hashlib.sha256(expected.source.encode()).hexdigest()
    assert out["size_bytes"] == len(expected.source.encode())
    assert [r["rung"] for r in out["source_map"]] == [r["id"] for r in ladder["rungs"]]


def test_problems_are_a_result_of_validate_and_an_error_of_compile(ada: TestClient) -> None:
    ladder = example("ladder/valid-batch-mixer.json")
    ladder["rungs"][1]["logic"]["items"][0]["tag"] = "MISSING"
    answer = ada.post("/v1/ladder/validate", json={"ladder": ladder})
    assert answer.status_code == 200
    [problem] = answer.json()["problems"]
    assert answer.json()["valid"] is False
    path = "rungs[1].logic.items[0].tag"
    assert (problem["code"], problem["rung"], problem["path"]) == ("unknown_name", "filled", path)

    refused = ada.post("/v1/ladder/compile", json={"ladder": ladder})
    assert refused.status_code == 422
    error = refused.json()["error"]
    assert error["code"] == "validation_error"
    assert error["message"] == "The ladder has a problem."
    assert error["details"] == [
        {
            "location": ["ladder", "rungs", 1, "logic", "items", 0, "tag"],
            "message": problem["message"],
            "type": "unknown_name",
            "rung": "filled",
            "path": path,
        }
    ]


def test_the_io_map_is_checked_as_the_specification_holds_it(ada: TestClient) -> None:
    ladder = example("ladder/valid-batch-mixer.json")
    io = example("io-spec/valid-batch-mixer.json")["io"]
    body = {"ladder": ladder, "io": io}
    assert ada.post("/v1/ladder/validate", json=body).json()["valid"] is True
    io[0]["address"] = 9
    [problem] = ada.post("/v1/ladder/validate", json=body).json()["problems"]
    assert (problem["code"], problem["path"]) == ("io_mismatch", "io[0]")


@pytest.mark.parametrize("path", ["/v1/ladder/validate", "/v1/ladder/compile"])
def test_shapes_sizes_and_depths_are_refused(ada: TestClient, path: str) -> None:
    raw = example("ladder/invalid-raw-st.json")
    shape = ada.post(path, json={"ladder": raw})
    assert shape.status_code == 422
    assert {d["type"] for d in shape.json()["error"]["details"]} == {"shape"}
    assert ada.post(path, json={"ladder": "PROGRAM p"}).status_code == 422
    assert ada.post(path, json={}).status_code == 422
    assert ada.post(path, json={"ladder": raw, "check": False}).status_code == 422

    ladder = example("ladder/valid-batch-mixer.json")
    large = ada.post(path, json={"ladder": {**ladder, "padding": "x" * 300_000}})
    assert large.status_code == 413
    assert large.json()["error"]["code"] == "payload_too_large"

    # Nested far deeper than any parser likes: refused, never a 500.
    for depth in (50, 5_000, 40_000):
        deep = '{"type":"series","items":[' * depth + '{"type":"no","tag":"A"}' + "]}" * depth
        answer = ada.post(
            path,
            content=json.dumps({"ladder": ladder}).replace('"rungs": [', '"rungs": [' + deep + ","),
            headers={"content-type": "application/json"},
        )
        assert answer.status_code in (400, 413, 422), (depth, answer.status_code)


def test_text_the_database_cannot_store_is_refused(ada: TestClient) -> None:
    ladder = example("ladder/valid-batch-mixer.json")
    for text in ("a\u0000b", "a\ud800b"):
        ladder["rungs"][0]["comment"] = text
        answer = ada.post(
            "/v1/ladder/validate",
            content=json.dumps({"ladder": ladder}),
            headers={"content-type": "application/json"},
        )
        assert answer.status_code == 422, repr(text)


def test_both_operations_share_one_limit(ada: TestClient) -> None:
    ladder = example("ladder/valid-every-element.json")
    for index in range(120):
        path = "/v1/ladder/validate" if index % 2 else "/v1/ladder/compile"
        assert ada.post(path, json={"ladder": ladder}).status_code == 200
    limited = ada.post("/v1/ladder/validate", json={"ladder": ladder})
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1
