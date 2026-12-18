"""Both workers as real processes on the Redis queues (ADR-0015, ADR-0016 section 3; P4).

The API runs in the test process with its real Redis queues; the email worker
(``python -m aiplc_worker``) and the run worker (``python -m aiplc_worker runs``) run as
subprocesses, exactly as deployed. The plant is the motor plant cut to two 5 s scenarios.

- Five queued runs on one run worker complete in order, each once (a duplicated message is
  dropped), with no container left behind.
- An email is delivered while a run is executing.
- A run worker killed mid-run: the next worker ends the run ``error`` (``worker_lost``), the
  reaper removes both containers, and the reclaimed message does not run it again.
"""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest
import redis
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine

from aiplc_api.main import create_app
from aiplc_core.kernel.crypto import new_secrets_key
from aiplc_core.kernel.jobs import RUN_CONSUMER_GROUP, RUN_STREAM
from aiplc_core.kernel.mail.sender import MemoryMailSender
from aiplc_core.modules.runs import EXECUTE_JOB

from ....conftest import BASE_URL, ORIGIN, Harness, make_settings
from ..conftest import REPO
from .conftest import labelled_containers

pytestmark = pytest.mark.integration

GOLDEN = (REPO / "plants" / "motor-start-stop" / "golden.st").read_text(encoding="utf-8")
HEARTBEAT_TIMEOUT_SECONDS = 30
TIME_LIMIT_CAP_SECONDS = 60
IDLE_TIMEOUT_SECONDS = 120


@dataclass
class Workers:
    harness: Harness
    env: dict[str, str]
    logs: Path
    redis_url: str
    processes: dict[str, subprocess.Popen[bytes]] = field(
        default_factory=dict[str, subprocess.Popen[bytes]]
    )

    def start(self, name: str, *args: str) -> None:
        log = (self.logs / f"{name}.log").open("ab")
        self.processes[name] = subprocess.Popen(  # noqa: S603 - fixed argument list, no shell
            [sys.executable, "-m", "aiplc_worker", *args],
            env=self.env,
            cwd=REPO,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )

    def kill(self, name: str) -> None:
        """SIGKILL the worker and every process it started (Taskiq forks its workers)."""
        process = self.processes.pop(name)
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=10)

    def stop_all(self) -> None:
        for process in self.processes.values():
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
        for process in self.processes.values():
            try:
                process.wait(timeout=60)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=10)
        self.processes.clear()

    def log(self, name: str) -> str:
        return (self.logs / f"{name}.log").read_text(encoding="utf-8", errors="replace")

    # --- runs ---------------------------------------------------------------------------------

    def new_run(self, client: TestClient, project_id: str, program_id: str) -> str:
        body = {"program_id": program_id, "plant_id": "motor-start-stop"}
        response = client.post("/v1/runs", json=body)
        assert response.status_code == 202, response.text
        return str(response.json()["id"])

    def wait_for(
        self,
        client: TestClient,
        run_id: str,
        predicate: Callable[[dict[str, Any]], bool],
        timeout: float,
    ) -> dict[str, Any]:
        return wait(lambda: _ok(client.get(f"/v1/runs/{run_id}").json(), predicate), timeout)

    def oldest_pending_ms(self) -> int:
        """How long the oldest unacknowledged run message has waited since its delivery."""
        client = redis.Redis.from_url(self.redis_url)  # pyright: ignore[reportUnknownMemberType]
        try:
            entries: Any = client.xpending_range(
                RUN_STREAM, RUN_CONSUMER_GROUP, min="-", max="+", count=10
            )
            return max((int(e["time_since_delivered"]) for e in entries), default=0)
        finally:
            client.close()

    def pending(self) -> int:
        """Messages on the run stream delivered to a worker and not yet acknowledged."""
        client = redis.Redis.from_url(self.redis_url)  # pyright: ignore[reportUnknownMemberType]
        try:
            summary: Any = client.xpending(RUN_STREAM, RUN_CONSUMER_GROUP)
            return int(summary["pending"])
        except redis.ResponseError:
            return 0
        finally:
            client.close()


def _ok(run: dict[str, Any], predicate: Callable[[dict[str, Any]], bool]) -> dict[str, Any] | None:
    return run if predicate(run) else None


def wait[T](probe: Callable[[], T | None], timeout: float, interval: float = 0.5) -> T:
    deadline = time.monotonic() + timeout
    while True:
        value = probe()
        if value:  # a row list, a run or True; empty, None and False keep waiting
            return value
        if time.monotonic() > deadline:
            raise AssertionError(f"timed out after {timeout} s")
        time.sleep(interval)


@pytest.fixture
def workers(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path, tmp_path: Path
) -> Iterator[Workers]:
    key = new_secrets_key()
    overrides: dict[str, Any] = {
        "secrets_key": key,
        "runs_concurrent_limit": 5,
        "run_time_limit_max_seconds": TIME_LIMIT_CAP_SECONDS,
        "run_idle_timeout_seconds": IDLE_TIMEOUT_SECONDS,
        "run_heartbeat_timeout_seconds": HEARTBEAT_TIMEOUT_SECONDS,
    }
    settings = make_settings(database_url, redis_url, **overrides)
    env = {
        **os.environ,
        "AIPLC_DATABASE_URL": database_url,
        "AIPLC_REDIS_URL": redis_url,
        "AIPLC_SECRETS_KEY": key,
        "AIPLC_MAIL_SUPPRESS_SEND": "true",
        "AIPLC_PLANTS_DIR": str(plants_dir),
        "AIPLC_RUN_TIME_LIMIT_MAX_SECONDS": str(TIME_LIMIT_CAP_SECONDS),
        "AIPLC_RUN_IDLE_TIMEOUT_SECONDS": str(IDLE_TIMEOUT_SECONDS),
        "AIPLC_RUN_HEARTBEAT_TIMEOUT_SECONDS": str(HEARTBEAT_TIMEOUT_SECONDS),
        "AIPLC_LOG_LEVEL": "INFO",
    }
    app = create_app(settings)  # the real Redis queues, like production
    with TestClient(app, base_url=BASE_URL, headers={"Origin": ORIGIN}) as main:
        # Mail goes through the email worker; ``harness.mail`` stays empty in these tests.
        harness = Harness(
            app=app,
            main=main,
            mail=MemoryMailSender(),
            queue=app.state.kernel.queue,
            db=db,
            settings=settings,
        )
        opened = Workers(harness=harness, env=env, logs=tmp_path, redis_url=redis_url)
        try:
            yield opened
        finally:
            opened.stop_all()
            for client in harness._browsers:  # pyright: ignore[reportPrivateUsage]
                client.close()


def _member(workers: Workers) -> tuple[TestClient, str, str]:
    """A verified, signed-in member with a project and the golden program saved."""
    harness = workers.harness
    client = harness.browser()
    harness.register(client, "ada@example.com")
    harness.sql("UPDATE users SET email_verified_at = now()")
    harness.sign_in(client, "ada@example.com")
    project = client.post("/v1/projects", json={"name": "Motor"})
    assert project.status_code == 201, project.text
    project_id = str(project.json()["id"])
    program = client.post(f"/v1/projects/{project_id}/programs", json={"source": GOLDEN})
    assert program.status_code == 201, program.text
    return client, project_id, str(program.json()["id"])


def _terminal(run: dict[str, Any]) -> bool:
    return run["status"] in {"passed", "failed", "error", "cancelled", "timed_out"}


def test_five_queued_runs_complete_in_order_once_each(workers: Workers) -> None:
    client, project_id, program_id = _member(workers)
    run_ids = [workers.new_run(client, project_id, program_id) for _ in range(5)]
    # A duplicated message for the first run: the executor claims it once and drops the copy.
    kernel = workers.harness.app.state.kernel
    portal = workers.harness.main.portal
    assert portal is not None
    portal.call(kernel.run_queue.enqueue, EXECUTE_JOB, {"run_id": run_ids[0]})

    workers.start("runs", "runs")
    finished = [workers.wait_for(client, rid, _terminal, timeout=180) for rid in run_ids]

    assert [run["status"] for run in finished] == ["passed"] * 5, finished
    rows = [
        tuple(row)
        for row in workers.harness.sql(
            "SELECT id::text, attempt, started_at FROM runs ORDER BY created_at"
        )
    ]
    assert [row[0] for row in rows] == run_ids
    assert all(row[1] == 1 for row in rows)
    started = [row[2] for row in rows]
    assert started == sorted(started), "runs started in the order they were queued"
    completed = workers.harness.sql(
        "SELECT run_id::text, count(*) FROM run_events WHERE type = 'completed' GROUP BY run_id"
    )
    assert {tuple(row) for row in completed} == {(rid, 1) for rid in run_ids}
    wait(lambda: workers.pending() == 0, timeout=30)
    assert labelled_containers() == []


def test_an_email_is_delivered_during_a_run(workers: Workers) -> None:
    client, project_id, program_id = _member(workers)
    workers.start("jobs")
    workers.start("runs", "runs")
    run_id = workers.new_run(client, project_id, program_id)
    workers.wait_for(client, run_id, lambda r: r["current_scenario"] is not None, timeout=120)

    # Registering sends the verification email through the email worker's stream.
    workers.harness.register(workers.harness.browser(), "grace@example.com", name="Grace")
    wait(
        lambda: workers.harness.sql(
            "SELECT 1 FROM email_deliveries WHERE template = 'verify_email'"
        ),
        timeout=15,
    )
    run = client.get(f"/v1/runs/{run_id}").json()
    assert not _terminal(run), "the email arrived while the run was still executing"

    assert client.post(f"/v1/runs/{run_id}/cancel").status_code == 202
    workers.wait_for(client, run_id, _terminal, timeout=60)


def test_a_killed_run_worker_is_reaped_and_not_run_again(workers: Workers) -> None:
    client, project_id, program_id = _member(workers)
    workers.start("runs", "runs")
    run_id = workers.new_run(client, project_id, program_id)
    workers.wait_for(client, run_id, lambda r: r["current_scenario"] is not None, timeout=120)
    assert labelled_containers(), "the pair is running"

    workers.kill("runs")

    # Once the heartbeat is older than the timeout, a new worker's first maintenance pass
    # ends the run and removes the dead worker's containers.
    wait(
        lambda: workers.harness.sql(
            "SELECT 1 FROM runs WHERE id = :id"
            " AND heartbeat_at < now() - make_interval(secs => :timeout + 1)",
            id=run_id,
            timeout=HEARTBEAT_TIMEOUT_SECONDS,
        ),
        timeout=HEARTBEAT_TIMEOUT_SECONDS + 30,
    )
    workers.start("runs-2", "runs")
    run = workers.wait_for(client, run_id, _terminal, timeout=60)
    assert run["status"] == "error" and run["failure_category"] == "worker_lost"
    wait(lambda: labelled_containers() == [], timeout=30)

    # The killed worker never acknowledged the message. taskiq-redis reclaims messages idle for
    # longer than the idle timeout only after a read that returned a new message, so once the
    # message is old enough another run is queued: the worker executes it, then reclaims the old
    # message, finds its run finished and drops it.
    wait(
        lambda: workers.oldest_pending_ms() >= IDLE_TIMEOUT_SECONDS * 1000, timeout=150, interval=2
    )
    second = workers.new_run(client, project_id, program_id)
    assert workers.wait_for(client, second, _terminal, timeout=120)["status"] == "passed"
    wait(lambda: workers.pending() == 0, timeout=60, interval=2)
    rows = workers.harness.sql("SELECT status, attempt FROM runs WHERE id = :id", id=run_id)
    assert tuple(rows[0]) == ("error", 1)
    assert "run.dropped" in workers.log("runs-2")
    assert labelled_containers() == []
