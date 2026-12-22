"""Ladder programs (docs/specs/runs.md section 1): stored with the ST compiled from them."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError

from aiplc_ladder import compile_ladder, parse_ladder

from .conftest import GOOD, Runs

ROOT = Path(__file__).parents[5]


def ladder(name: str = "plants/motor-start-stop/golden.ladder.json") -> dict[str, Any]:
    document: dict[str, Any] = json.loads((ROOT / name).read_text())
    return document


def body(document: dict[str, Any], **more: Any) -> dict[str, Any]:
    return {"source_kind": "ladder", "ladder": document, **more}


def test_a_ladder_program_is_saved_with_its_compiled_st(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    saved = ada.post(path, json=body(ladder(), label="Ladder"))
    assert saved.status_code == 201, saved.text
    program = saved.json()
    compiled = compile_ladder(parse_ladder(ladder()))
    assert program["source"] == compiled.source
    assert (program["source_kind"], program["origin"]) == ("ladder", "manual")

    view = ada.get(f"/v1/programs/{program['id']}/ladder").json()
    assert view["program_id"] == program["id"]
    assert view["source_kind"] == "ladder"
    assert view["source"] == compiled.source
    assert parse_ladder(view["ladder"]) == parse_ladder(ladder())
    assert [lines["rung"] for lines in view["source_map"]] == [r["id"] for r in ladder()["rungs"]]
    # The saved ladder can be sent back as it was read.
    again = ada.post(path, json=body(view["ladder"]))
    assert again.status_code == 200
    assert again.json()["id"] == program["id"]
    [listed] = ada.get(path).json()["items"]
    assert listed["source_kind"] == "ladder"
    assert "ladder" not in listed


def test_an_st_program_has_no_ladder(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    # The body clients sent before B6, and the same with its kind.
    old = ada.post(path, json={"source": GOOD})
    assert old.status_code == 201
    assert old.json()["source_kind"] == "st"
    assert ada.post(path, json={"source_kind": "st", "source": GOOD}).status_code == 200
    view = ada.get(f"/v1/programs/{old.json()['id']}/ladder").json()
    assert view == {
        "program_id": old.json()["id"],
        "source_kind": "st",
        "ladder": None,
        "source": GOOD,
        "source_map": None,
    }


def test_edited_st_never_keeps_the_old_ladder(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    first = ada.post(path, json=body(ladder())).json()
    # Saving its ST unchanged is the same program; an edit is an ST program.
    assert ada.post(path, json={"source": first["source"]}).json()["id"] == first["id"]
    edited = ada.post(path, json={"source": first["source"] + "\n"}).json()
    assert (edited["version"], edited["source_kind"]) == (2, "st")
    assert ada.get(f"/v1/programs/{edited['id']}/ladder").json()["ladder"] is None
    # A ladder equal to an older version, or saved after its own ST, is a new version.
    third = ada.post(path, json=body(ladder())).json()
    assert (third["version"], third["source_kind"]) == (3, "ladder")
    ada.post(path, json={"source": GOOD})
    st = ada.post(path, json={"source": third["source"]}).json()
    assert st["source_kind"] == "st"
    fifth = ada.post(path, json=body(ladder())).json()
    assert (fifth["version"], fifth["sha256"]) == (6, st["sha256"])


@pytest.mark.parametrize(
    ("change", "status"),
    [
        ({"ladder": None}, 422),
        ({"source": GOOD}, 422),
        ({"source_kind": "fbd"}, 422),
        ({"source_kind": "st"}, 422),
        ({"source_kind": ["ladder"]}, 422),
    ],
)
def test_bodies_that_mix_or_miss_kinds_are_refused(
    runs_harness: Runs, change: dict[str, Any], status: int
) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    assert ada.post(path, json={**body(ladder()), **change}).status_code == status
    assert ada.get(path).json()["items"] == []


def test_a_ladder_with_problems_is_not_saved(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    document = ladder()
    document["rungs"].append({**document["rungs"][0], "id": "again"})
    refused = ada.post(path, json=body(document))
    assert refused.status_code == 422
    details = refused.json()["error"]["details"]
    assert details[0]["type"] == "double_coil"
    assert details[0]["rung"] == "again"
    assert ada.get(path).json()["items"] == []


def test_other_organisations_ladders_answer_404(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    program = ada.post(path, json=body(ladder())).json()
    bob = runs_harness.harness.user("bob@example.com")
    assert bob.get(f"/v1/programs/{program['id']}/ladder").status_code == 404


def test_the_database_keeps_kind_and_ladder_together(runs_harness: Runs, db: Engine) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    path = f"/v1/projects/{runs_harness.project(ada)}/programs"
    ada.post(path, json=body(ladder()))
    copy = """
        INSERT INTO program_versions (id, organization_id, project_id, version, origin, sha256,
            size_bytes, source, created_at, source_kind, ladder_model, ladder_source_map)
        SELECT gen_random_uuid(), organization_id, project_id, version + 1, origin, sha256,
            size_bytes, source, created_at, {} FROM program_versions
    """
    for values in (
        "'st', ladder_model, NULL",
        "'ladder', NULL, NULL",
        "'ladder', ladder_model, NULL",
    ):
        with pytest.raises(DBAPIError, match="ck_program_versions_ladder_model"), db.begin() as c:
            c.execute(text(copy.format(values)))
    with pytest.raises(DBAPIError), db.begin() as c:
        c.execute(text("UPDATE program_versions SET ladder_model = '{}'"))
