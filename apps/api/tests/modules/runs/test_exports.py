"""``export.v1`` (docs/specs/export.md) through the HTTP layer, on real runs of the harness."""

from __future__ import annotations

import hashlib
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient

from aiplc_core.modules.exports.service import file_name
from aiplc_ladder.export import check_export
from aiplc_simulator.registry import PlantRegistry

from .conftest import Runs
from .test_agent import BAD, BROKEN, GOOD, ladder, new_run

ROOT = Path(__file__).parents[5]
#: The test compiler and runtime read words in the comments (see conftest); the rest is real ST.
LATCH = """PROGRAM Main
  VAR
    START_PB AT %IX0.0 : BOOL;  (* my own words *)
    ESTOP AT %IX0.2 : BOOL;
    MOTOR AT %QX0.0 : BOOL;
  END_VAR
  (* {words} *)
  MOTOR := (START_PB OR MOTOR) AND NOT ESTOP;
END_PROGRAM
"""
PASSING = LATCH.replace("{words}", "latch")
FAILING = LATCH.replace("{words}", "BAD: never runs the motor")
NOT_COMPILING = LATCH.replace("{words}", "SYNTAX ERROR")
SHOWN = "Draft — requires engineer review"


def described(client: TestClient, program_id: str) -> dict[str, Any]:
    answer = client.get(f"/v1/programs/{program_id}/exports")
    assert answer.status_code == 200, answer.text
    body: dict[str, Any] = answer.json()
    return body


def download(client: TestClient, program_id: str, file_format: str) -> bytes:
    answer = client.get(f"/v1/programs/{program_id}/export", params={"format": file_format})
    assert answer.status_code == 200, answer.text
    return answer.content


def words(document: bytes) -> str:
    """The header's text without its line breaks."""
    return " ".join(document.decode().split())


def verified(r: Runs, client: TestClient, source: str) -> tuple[dict[str, Any], dict[str, Any]]:
    run = r.new_run(client, source)
    r.execute(run["id"])
    done = client.get(f"/v1/runs/{run['id']}").json()
    return client.get(f"/v1/programs/{run['program_id']}").json(), done


def test_a_program_that_passed(
    runs_harness: Runs, plants_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    program, run = verified(runs_harness, ada, PASSING)
    assert run["status"] == "passed"

    shown = described(ada, program["id"])
    assert shown["verification"] == {
        "status": "passed",
        "summary": shown["verification"]["summary"],
        "run_id": run["id"],
        "verification_level": "reference_plant",
        "plant_name": "Motor start-stop",
        "scenarios_passed": 2,
        "scenarios_total": 2,
        "assertions_failed": 0,
        "finished_at": run["finished_at"],
    }
    assert shown["verification"]["summary"].startswith(
        "PASSED. 2 of 2 scenarios passed on the simulated plant Motor start-stop."
    )
    assert (shown["written_as"], shown["scripted"], shown["version"]) == ("st", False, 1)
    assert shown["draft_label"] == SHOWN
    assert shown["formats"] == [
        {"format": "st", "filename": "motor-v1.st", "available": True, "reasons": []},
        {
            "format": "plcopen-xml",
            "filename": "motor-v1.plcopen.xml",
            "available": True,
            "reasons": [],
        },
    ]

    route = f"/v1/programs/{program['id']}/export"
    for file_format, media, name in (
        ("st", "text/plain; charset=utf-8", "motor-v1.st"),
        ("plcopen-xml", "application/xml", "motor-v1.plcopen.xml"),
    ):
        answer = ada.get(route, params={"format": file_format})
        assert answer.headers["content-type"] == media
        assert answer.headers["content-disposition"] == f'attachment; filename="{name}"'
        assert answer.headers["x-content-type-options"] == "nosniff"
        text = words(answer.content)
        for fact in (
            SHOWN,
            shown["verification"]["summary"],
            program["sha256"],
            run["id"],
            run["plant_version"],
            "reference plant, level 3",
            "strucpp 1.0.0",
            "OpenPLC Runtime v4.4.1",
            "seed 0",
            "A user of the project",
        ):
            assert fact in text, (file_format, fact)
        # The same program and result give the same bytes.
        assert ada.get(route, params={"format": file_format}).content == answer.content

    saved = download(ada, program["id"], "st").partition(b"\n*)\n\n")[2]
    assert hashlib.sha256(saved).hexdigest() == program["sha256"]
    document = download(ada, program["id"], "plcopen-xml")
    check_export(document, PASSING)
    # Meanings come from the plant of the run; the program's own words stay.
    text = document.decode()
    assert "Input, verified at %IX0.0, not linked | Start pushbutton (normally open)" in text
    assert "| my own words<" in text
    assert "ESTOP is an emergency stop that reads TRUE while pressed. NOT LINKED" in text

    # A plant that changed since the run explains nothing: it is not what was tested.
    path = plants_dir / "motor-start-stop" / "plant.yaml"
    changed = yaml.safe_load(path.read_text())
    changed["io"][0]["description"] = "Something else now"
    path.write_text(yaml.safe_dump(changed))
    service = runs_harness.harness.app.state.modules.exports
    monkeypatch.setattr(service, "_plants", PlantRegistry(plants_dir))
    text = download(ada, program["id"], "plcopen-xml").decode()
    assert "Something else now" not in text and "Start pushbutton" not in text
    assert "verified at %IX0.0, not linked | my own words" in text


def test_failed_and_unverified_programs_say_so_first(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    for source, summary in (
        (FAILING, "FAILED. 0 of 2 scenarios passed on the simulated plant Motor start-stop"),
        (NOT_COMPILING, "FAILED. The program does not compile, so nothing was tested."),
    ):
        program, run = verified(runs_harness, ada, source)
        shown = described(ada, program["id"])["verification"]
        assert (shown["status"], shown["run_id"]) == ("failed", run["id"])
        assert shown["summary"].startswith(summary)
        for file_format in ("st", "plcopen-xml"):
            text = words(download(ada, program["id"], file_format))
            assert summary in text
            assert "PASSED" not in text and "verified at" not in text

    project = runs_harness.project(ada, "New")
    program = runs_harness.program(ada, project, PASSING)
    shown = described(ada, program["id"])["verification"]
    assert shown == {
        "status": "not_verified",
        "summary": "NOT VERIFIED. No run of this version has finished with a result.",
        **dict.fromkeys(("run_id", "verification_level", "plant_name", "scenarios_passed")),
        **dict.fromkeys(("scenarios_total", "assertions_failed", "finished_at")),
    }
    text = words(download(ada, program["id"], "plcopen-xml"))
    assert "NOT VERIFIED" in text and "PASSED" not in text
    # Without a run there is no plant to explain a point, only the program's own comment.
    assert "saved with the address %IX0.0, not linked | my own words" in text
    assert "Start pushbutton" not in text


def test_the_newest_verdict_decides_and_other_endings_do_not(runs_harness: Runs) -> None:
    r = runs_harness
    ada = r.harness.user("ada@example.com")
    program, passed = verified(r, ada, PASSING)
    waiting = r.create(ada, program["id"])
    assert described(ada, program["id"])["verification"]["run_id"] == passed["id"]
    assert ada.post(f"/v1/runs/{waiting['id']}/cancel").status_code in (200, 202)
    assert ada.get(f"/v1/runs/{waiting['id']}").json()["status"] == "cancelled"
    assert described(ada, program["id"])["verification"]["run_id"] == passed["id"]
    newer = r.create(ada, program["id"])
    r.execute(newer["id"])
    assert described(ada, program["id"])["verification"]["run_id"] == newer["id"]
    # Another version of the project does not inherit the result.
    other = r.program(ada, program["project_id"], PASSING + "\n")
    assert described(ada, other["id"])["verification"]["status"] == "not_verified"


@pytest.mark.parametrize("first", [BAD, BROKEN])
def test_an_attempt_the_agent_did_not_keep_shows_its_own_result(
    runs_harness: Runs, monkeypatch: pytest.MonkeyPatch, first: str
) -> None:
    r = runs_harness
    r.harness.settings.ai_fake = True
    answers = iter([first, GOOD])

    def fixture(_: str) -> str:
        return json.dumps(ladder(next(answers)))

    monkeypatch.setattr(r.harness.app.state.modules.agent, "fixture", fixture)
    ada = r.harness.user("ada@example.com")
    run = new_run(r, ada)
    r.execute(run)
    dropped, kept = ada.get(f"/v1/runs/{run}/rounds").json()
    assert kept["selected"]

    shown = described(ada, dropped["program_id"])
    assert shown["verification"]["status"] == "failed"
    assert shown["verification"]["run_id"] == run
    assert shown["verification"]["summary"].startswith("FAILED. This is attempt 1 of an agent run")
    assert "FAILED. This is attempt 1" in words(download(ada, dropped["program_id"], "st"))

    shown = described(ada, kept["program_id"])
    assert (shown["written_as"], shown["scripted"]) == ("ladder", True)
    assert shown["verification"]["status"] == "passed"
    assert shown["verification"]["verification_level"] == "specification"
    for file_format in ("st", "plcopen-xml"):
        text = words(download(ada, kept["program_id"], file_format))
        assert "The scripted model, a development stand-in that is not an AI model" in text
        assert "Written in ladder and exported as Structured Text" in text
        assert "scripted inputs, level 1" in text
    # Meanings of a program checked against its own specification come from that specification.
    text = download(ada, kept["program_id"], "plcopen-xml").decode()
    assert "contact normally open: TRUE while operated" in text


def test_a_program_without_an_xml_export(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    source = PASSING.replace("MOTOR :=", "{x} %MX0.0 := TRUE; MOTOR :=")
    program = runs_harness.program(ada, runs_harness.project(ada), source)
    by_format = {f["format"]: f for f in described(ada, program["id"])["formats"]}
    assert by_format["st"]["available"] is True
    xml = by_format["plcopen-xml"]
    assert xml["available"] is False
    assert [(r["code"], r["line"]) for r in xml["reasons"]] == [
        ("pragma", 8),
        ("direct_address", 8),
    ]
    refused = ada.get(f"/v1/programs/{program['id']}/export", params={"format": "plcopen-xml"})
    assert refused.status_code == 409
    error = refused.json()["error"]
    assert error["code"] == "conflict"
    assert error["message"] == "This program cannot be exported as PLCopen XML."
    assert error["details"] == xml["reasons"]
    assert download(ada, program["id"], "st").endswith(source.encode())


def test_another_organisation_sees_nothing(runs_harness: Runs) -> None:
    r = runs_harness
    ada = r.harness.user("ada@example.com")
    program = r.program(ada, r.project(ada), PASSING)
    outsider = r.harness.user("eve@example.com")
    unknown = "00000000-0000-4000-8000-000000000000"
    for client, program_id, expected in (
        (outsider, program["id"], 404),
        (ada, unknown, 404),
        (r.harness.browser(), program["id"], 401),
    ):
        for route in ("exports", "export?format=st", "export?format=plcopen-xml"):
            answer = client.get(f"/v1/programs/{program_id}/{route}")
            assert answer.status_code == expected, (route, answer.text)
            assert "START_PB" not in answer.text
    for query in ("", "?format=ladder", "?format=ld"):
        assert ada.get(f"/v1/programs/{program['id']}/export{query}").status_code == 422


def test_names_and_labels_cannot_leave_the_header(runs_harness: Runs) -> None:
    r = runs_harness
    ada = r.harness.user("ada@example.com")
    name = 'x"; *) <b>& \r\nSet-Cookie: a=b'
    created = ada.post("/v1/projects", json={"name": name})
    project = created.json()["id"] if created.status_code == 201 else r.project(ada, 'x"; *) <b>&')
    saved = ada.post(
        f"/v1/projects/{project}/programs",
        json={"source": PASSING, "label": "*) MOTOR := TRUE; (* ]]> </xhtml>"},
    )
    assert saved.status_code == 201, saved.text
    program_id = saved.json()["id"]
    answer = ada.get(f"/v1/programs/{program_id}/export", params={"format": "plcopen-xml"})
    assert "set-cookie" not in answer.headers
    assert answer.headers["content-disposition"].startswith('attachment; filename="x-b')
    check_export(answer.content, PASSING)
    ET.fromstring(answer.content)  # noqa: S314 - our own output
    head = download(ada, program_id, "st").decode().removesuffix(PASSING)
    assert head.count("(*") == head.count("*)") == 1


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Tank line", "tank-line-v3.st"),
        ("Čerpací stanice №2", "cerpaci-stanice-no2-v3.st"),
        ("../../etc/passwd", "etc-passwd-v3.st"),
        ("水处理", "program-v3.st"),
        ("a" * 200, f"{'a' * 60}-v3.st"),
        ("a" * 59 + " b", f"{'a' * 59}-v3.st"),
    ],
)
def test_file_names_are_plain(name: str, expected: str) -> None:
    assert file_name(name, 3, "st") == expected


def test_both_operations_share_one_limit(runs_harness: Runs) -> None:
    r = runs_harness
    r.harness.settings.export_rate_limit = 4
    ada = r.harness.user("ada@example.com")
    program = r.program(ada, r.project(ada), PASSING)
    for route in ("exports", "export?format=st", "exports", "export?format=st"):
        assert ada.get(f"/v1/programs/{program['id']}/{route}").status_code == 200
    limited = ada.get(f"/v1/programs/{program['id']}/exports")
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1


@pytest.mark.parametrize("name", ["golden.st", "golden.ladder.json"])
def test_the_wastewater_reference_exports(runs_harness: Runs, name: str) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    text = (ROOT / "plants/wastewater-sbr" / name).read_text()
    body = (
        {"source_kind": "ladder", "ladder": json.loads(text)}
        if name.endswith(".json")
        else {"source": text}
    )
    project = runs_harness.project(ada)
    program = ada.post(f"/v1/projects/{project}/programs", json=body).json()
    check_export(download(ada, program["id"], "plcopen-xml"), program["source"])
