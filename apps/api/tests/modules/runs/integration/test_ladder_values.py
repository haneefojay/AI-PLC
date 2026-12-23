"""Ladder programs on the real pair: same verdicts, and what the PLC held inside (F6, ADR-0019).

The reference ladders run with recording on. Every rung is drawn from one read, so the power that
reaches a coil always agrees with the coil (docs/specs/internal-values.md section 4).
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from aiplc_ladder import parse_ladder, value_names
from aiplc_ladder.testing import LadderInterpreter

from ..conftest import REPO
from .conftest import RealRuns

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("plant_id", ["motor-start-stop", "tank-fill-drain", "wastewater-sbr"])
def test_a_golden_ladder_passes_with_its_internal_values(
    real_runs: RealRuns, plant_id: str
) -> None:
    document = json.loads((REPO / "plants" / plant_id / "golden.ladder.json").read_text())
    ladder = parse_ladder(document)
    ada = real_runs.harness.user("ada@example.com")
    path = f"/v1/projects/{real_runs.project(ada)}/programs"
    program = ada.post(path, json={"source_kind": "ladder", "ladder": document})
    assert program.status_code == 201, program.text
    run = real_runs.create(ada, program.json()["id"], plant_id=plant_id)

    real_runs.execute(run["id"])

    report: dict[str, Any] = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert report["status"] == "passed", report
    for scenario in report["scenarios"]:
        url = f"/v1/runs/{run['id']}/internal-values"
        response = ada.get(url, params={"scenario": scenario["id"]})
        assert response.status_code == 200, response.text
        record = response.json()
        columns = {c["name"]: c["values"] for c in record["values"]}
        assert set(columns) == set(value_names(ladder))
        trace = ada.get(f"/v1/runs/{run['id']}/trace", params={"scenario": scenario["id"]}).json()
        # One read per 50 ms step; a busy machine may miss a few.
        assert len(record["t_ms"]) > 0.9 * len(trace["t_ms"])

        state = LadderInterpreter(ladder)
        for index in range(len(record["t_ms"])):
            state.values.update({name: values[index] for name, values in columns.items()})
            for rung in ladder.rungs:
                if rung.kind == "st":
                    continue
                block = rung.block
                power = bool(state.values[f"{block.name}.Q"]) if block else None
                if power is None:
                    power = rung.logic is None or state.passes(rung.logic)
                for output in rung.outputs:
                    if output.type == "coil":
                        assert state.values[output.tag] == power, (scenario["id"], rung.id, index)
