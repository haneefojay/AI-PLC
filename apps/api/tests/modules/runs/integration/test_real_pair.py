"""Runs on the real sandbox pair (docs/specs/runs.md, ADR-0016; roadmap index section 5, P4).

- Every golden program passes and every known-bad program fails naming its ``fails`` assertion,
  for the motor and tank plants, through the API, the executor, the compiler and the sandbox.
  The wastewater plant takes over 3 minutes a run, so one known-bad program stands for it here and
  its golden ladder in ``test_ladder_values.py``. All its programs run on the real runtime in the
  simulator's suite (``make integration K=wastewater``).
- The runtime container is isolated: non-root, read-only, no capabilities, only loopback, no
  DNS, no egress, the host and other runs unreachable.
- Cancel and the time limit end the run and tear the pair down.
"""

from __future__ import annotations

import json
import time
import uuid
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from aiplc_core.modules import runs
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.safety import rules_for

from ....conftest import make_settings
from ...admin.test_admin import BASE, WHY, operator
from ..conftest import REPO
from .conftest import RealRuns, docker, labelled_containers, sandbox_config

pytestmark = pytest.mark.integration

REGISTRY = PlantRegistry(REPO / "plants")
#: Of the wastewater plant's programs, only these run here.
WASTEWATER = {"estop-ignored"}


def _cases() -> list[Any]:
    cases: list[Any] = []
    for plant in REGISTRY.plants():
        reference = plant.spec.reference
        if reference is None or plant.rig_times:
            continue
        long = plant.id == "wastewater-sbr"
        if not long:
            cases.append(
                pytest.param(plant.id, reference.golden, None, None, id=f"{plant.id}-golden")
            )
        for entry in reference.known_bad:
            name = Path(entry.file).stem
            if long and name not in WASTEWATER:
                continue
            cases.append(
                pytest.param(
                    plant.id, entry.file, entry.scenario, entry.fails, id=f"{plant.id}-{name}"
                )
            )
    return cases


def _source(plant_id: str, file: str) -> str:
    plant = REGISTRY.get(plant_id)
    assert plant.directory is not None
    return (plant.directory / file).read_text(encoding="utf-8")


@pytest.mark.parametrize(("plant_id", "file", "scenario", "fails"), _cases())
def test_reference_programs_on_the_real_pair(
    real_runs: RealRuns, plant_id: str, file: str, scenario: str | None, fails: str | None
) -> None:
    ada = real_runs.harness.user("ada@example.com")
    project_id = real_runs.project(ada)
    program = real_runs.program(ada, project_id, _source(plant_id, file))
    run = real_runs.create(ada, program["id"], plant_id=plant_id)

    real_runs.execute(run["id"])

    report: dict[str, Any] = ada.get(f"/v1/runs/{run['id']}/report").json()
    settings = real_runs.harness.settings
    provenance = report["provenance"]
    assert report["verification_level"] == "reference_plant"
    assert report["draft_label"] == "Draft — requires engineer review"
    assert provenance["runtime"]["image"] == settings.plc_runtime_image
    assert provenance["sandbox_image"].startswith(settings.sandbox_image)
    assert provenance["compiler"]["name"] == "strucpp"
    assert provenance["program_sha256"] == program["sha256"]
    assert provenance["plant_version"] == report["plant"]["version"]
    assert provenance["seed"] == 0
    assert provenance["worker_version"] == "0.0.0-test"
    plant = REGISTRY.get(plant_id)
    assert [s["id"] for s in report["scenarios"]] == [s.id for s in plant.spec.scenarios]
    for scenario_report, scenario_spec in zip(
        report["scenarios"], plant.spec.scenarios, strict=True
    ):
        assert scenario_report["outcome"] != "not_run" and scenario_report["trace_sha256"]
        # The fixed safety rules (E-stop included) are judged on every scenario.
        fixed = {a["id"] for a in scenario_report["assertions"] if a["fixed"]}
        assert fixed == {rule.id for rule in rules_for(plant.spec, scenario_spec)}

    if fails is None:
        assert report["status"] == "passed", report
        assert all(s["outcome"] == "passed" for s in report["scenarios"])
        return
    assert report["status"] == "failed", report
    assert report["failure_category"] == "assertions_failed"
    named = next(s for s in report["scenarios"] if s["id"] == scenario)
    statuses = {a["id"]: a["status"] for a in named["assertions"]}
    assert statuses[fails] == "failed", f"{fails} must fail in {scenario}: {statuses}"


REFUSED_BUILD = """
PROGRAM Main
  VAR
    START_PB AT %IX0.0 : BOOL;
    MOTOR AT %QX0.0 : BOOL;
    STEP : INT;
  END_VAR
  VAR CONSTANT
    IDLE : INT := 0;
  END_VAR
  CASE STEP OF
    IDLE: MOTOR := START_PB;
  END_CASE;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK T0(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM I0 WITH T0 : Main;
  END_RESOURCE
END_CONFIGURATION
"""


def test_a_program_that_the_real_runtime_refuses_to_build_did_not_compile(
    real_runs: RealRuns,
) -> None:
    """The compiler takes a named constant as a CASE label; the runtime's build does not."""
    ada = real_runs.harness.user("ada@example.com")
    program = real_runs.program(ada, real_runs.project(ada), REFUSED_BUILD)
    run = real_runs.create(ada, program["id"], plant_id="motor-start-stop")
    real_runs.execute(run["id"])
    report: dict[str, Any] = ada.get(f"/v1/runs/{run['id']}/report").json()
    assert (report["status"], report["failure_category"]) == ("failed", "compile_error"), report
    [problem] = report["compile"]["diagnostics"]
    assert "cannot build this program" in problem["message"]
    assert "case IDLE" in problem["message"]


# --- isolation ---------------------------------------------------------------------------------

PROBE = r"""
import json, os, socket
result = {"uid": os.getuid(), "gid": os.getgid()}
with open("/proc/net/dev") as f:
    result["interfaces"] = sorted(l.split(":")[0].strip() for l in f.readlines()[2:])
with open("/proc/self/status") as f:
    status = dict(l.split(":", 1) for l in f if ":" in l)
result["cap_eff"] = status["CapEff"].strip()
result["no_new_privs"] = status["NoNewPrivs"].strip()
result["daemon_socket"] = os.path.exists("/var/run/docker.sock")
result["cap_bnd"] = status["CapBnd"].strip()
result["seccomp"] = status["Seccomp"].strip()
try:
    open("/probe", "w").close()
    result["root_writable"] = True
except OSError:
    result["root_writable"] = False
try:
    socket.getaddrinfo("example.com", 443)
    result["dns"] = "resolved"
except OSError as e:
    result["dns"] = type(e).__name__
result["connect"] = {}
for host, port in [("1.1.1.1", 443), ("8.8.8.8", 53), ("172.17.0.1", 2375), ("172.17.0.1", 5432)]:
    s = socket.socket()
    s.settimeout(3)
    try:
        s.connect((host, port))
        result["connect"][f"{host}:{port}"] = "connected"
    except OSError as e:
        result["connect"][f"{host}:{port}"] = type(e).__name__
    finally:
        s.close()
print(json.dumps(result))
"""

RUNTIME_PYTHON = "/workdir/venvs/runtime/bin/python3"


def _probe(container: str, python: str) -> dict[str, Any]:
    result = docker("exec", container, python, "-c", PROBE)
    assert result.returncode == 0, result.stderr
    probe: dict[str, Any] = json.loads(result.stdout)
    return probe


def _assert_isolated(probe: dict[str, Any]) -> None:
    assert probe["uid"] == 10001 and probe["gid"] == 10001
    assert probe["interfaces"] == ["lo"]
    assert probe["cap_eff"] == "0000000000000000"
    assert probe["cap_bnd"] == "0000000000000000"
    assert probe["seccomp"] == "2"
    assert probe["daemon_socket"] is False
    assert probe["no_new_privs"] == "1"
    assert probe["root_writable"] is False
    assert probe["dns"] != "resolved"
    assert all(outcome != "connected" for outcome in probe["connect"].values()), probe


async def test_the_runtime_is_isolated(database_url: str, redis_url: str) -> None:
    config = sandbox_config(make_settings(database_url, redis_url))
    manager = runs.SandboxManager(config)
    neighbour = runs.SandboxManager(replace(config, installation="neighbour"))
    first = await manager.start(uuid.uuid4(), attempt=1, worker_id="isolation-test")
    try:
        second = await manager.start(uuid.uuid4(), attempt=1, worker_id="isolation-test")
        try:
            # Both pairs run side by side; neither has any interface but its own loopback.
            for pair in (first, second):
                _assert_isolated(_probe(pair.runtime_name, RUNTIME_PYTHON))
                _assert_isolated(_probe(pair.driver_name, "python3"))
            # Another installation on this machine never sees them, so it cannot remove them.
            assert len(await manager.labelled()) == 4
            assert await neighbour.labelled() == []
        finally:
            await manager.teardown(second)
    finally:
        await manager.teardown(first)
    assert labelled_containers() == []


# --- cancel and time limit ---------------------------------------------------------------------


def _wait_until_simulating(real: RealRuns, client: Any, run_id: str) -> None:
    """Until a scenario runs: the pair is up (``simulating`` begins before it starts)."""
    real.wait_for(client, run_id, lambda r: r["current_scenario"] is not None, timeout=120)


@pytest.mark.parametrize("staff", [False, True], ids=["member", "staff"])
def test_cancel_tears_the_real_pair_down(short_real_runs: RealRuns, staff: bool) -> None:
    real = short_real_runs
    admin = operator(real.harness) if staff else None
    ada = real.harness.user("ada@example.com")
    project_id = real.project(ada)
    program = real.program(ada, project_id, _source("motor-start-stop", "golden.st"))
    run = real.create(ada, program["id"])
    future = real.start_execute(run["id"])
    _wait_until_simulating(real, ada, run["id"])
    assert labelled_containers(), "the pair is running"

    if admin:
        assert admin.post(f"{BASE}/runs/{run['id']}/cancel", json=WHY).status_code == 204
    else:
        assert ada.post(f"/v1/runs/{run['id']}/cancel").status_code == 202
    future.result(timeout=60)

    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "cancelled" and done["failure_category"] == "cancelled"
    assert labelled_containers() == []


def test_the_time_limit_tears_the_real_pair_down(short_real_runs: RealRuns) -> None:
    real = short_real_runs
    ada = real.harness.user("ada@example.com")
    project_id = real.project(ada)
    program = real.program(ada, project_id, _source("motor-start-stop", "golden.st"))
    run = real.create(ada, program["id"])
    real.harness.sql("UPDATE runs SET time_limit_seconds = 12 WHERE id = :id", id=run["id"])

    started = time.monotonic()
    real.execute(run["id"])

    done = ada.get(f"/v1/runs/{run['id']}").json()
    assert done["status"] == "timed_out" and done["failure_category"] == "time_limit"
    assert time.monotonic() - started < 40
    assert labelled_containers() == []
