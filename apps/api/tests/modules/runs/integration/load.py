"""Opt-in real worker load profiles. Execute with make load-local."""

import json
import os
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from ..conftest import REPO
from .conftest import labelled_containers
from .test_workers import Workers, _member, wait  # pyright: ignore[reportPrivateUsage]
from .test_workers import workers as workers

pytestmark = pytest.mark.integration


@pytest.fixture(scope="session", autouse=True)
def disposable_services() -> None:
    db = urlsplit(os.getenv("AIPLC_TEST_DATABASE_URL", ""))
    redis = urlsplit(os.getenv("AIPLC_TEST_REDIS_URL", ""))
    for url, path in ((db, "/aiplc_load"), (redis, "/11")):
        if url.hostname not in {"localhost", "127.0.0.1"} or url.path != path or url.query:
            pytest.fail(
                "Use dedicated loopback aiplc_load and Redis 11. See docs/guides/operations.md."
            )


def ready(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return True
    except OSError:
        return False


def test_worker_pool(workers: Workers, tmp_path: Path) -> None:
    size = int(os.environ.get("POOL_SIZE", "1"))
    assert size in (1, 2)
    count = 5 * size
    client, _, program = _member(workers)
    h = workers.harness
    staff = h.browser()
    email = "operator@example.com"
    h.register(staff, email)
    h.sql("UPDATE users SET email_verified_at=now() WHERE email=:email", email=email)
    h.sign_in(staff, email)
    h.accept_policies(staff)
    from ...identity.test_auth import enable_totp

    enable_totp(h, staff)
    h.sql(
        "INSERT INTO platform_staff SELECT id,'administrator',now(),'load' FROM users "
        "WHERE email=:email",
        email=email,
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    workers.env.update(
        AIPLC_AI_FAKE="true",
        AIPLC_SENTRY_DSN="",
        AIPLC_METRICS_DIRECTORY="",
        AIPLC_COMPILE_TIMEOUT_SECONDS="60",
        AIPLC_DEV_CONTAINER_TIMEOUT_SECONDS="60",
        AIPLC_RUNS_CONCURRENT_LIMIT=str(count),
        AIPLC_RUN_WORKER_PROCESSES=str(size),
        AIPLC_TRUSTED_ORIGINS='["http://localhost:3000"]',
    )
    with (tmp_path / "server.log").open("w") as log:
        server = subprocess.Popen(  # noqa: S603 - fixed local API
            [
                sys.executable,
                "-m",
                "uvicorn",
                "aiplc_api.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
            ],
            env=workers.env,
            stdout=log,
            stderr=log,
            cwd=REPO,
        )
        try:
            wait(lambda: ready(port) or None, timeout=60)
            workers.start("pool", "runs")
            name = h.settings.session_cookie_name
            env = {
                **os.environ,
                "B12_MEMBER": f"{name}={client.cookies[name]}",
                "B12_STAFF": f"{name}={staff.cookies[name]}",
                "B12_PROGRAM": program,
                "B12_WORKER": str(workers.processes["pool"].pid),
                "B12_COUNT": str(count),
            }
            subprocess.run(  # noqa: S603 - pinned Locust
                [  # noqa: S607
                    "uv",
                    "run",
                    "--no-project",
                    "--with",
                    "locust==2.42.6",
                    "locust",
                    "-f",
                    "scripts/worker_load.py",
                    "--headless",
                    "--only-summary",
                    "--users",
                    "1",
                    "--spawn-rate",
                    "1",
                    "--host",
                    f"http://127.0.0.1:{port}",
                ],
                env=env,
                cwd=REPO,
                timeout=900,
                check=True,
            )
        finally:
            server.terminate()
            server.wait(timeout=20)
    assert h.sql("SELECT count(*) FROM runs WHERE status='passed' AND attempt=1")[0][0] == count
    assert (
        len(
            h.sql(
                "SELECT run_id FROM run_events WHERE type='completed' GROUP BY run_id "
                "HAVING count(*)=1"
            )
        )
        == count
    )
    overlap = h.sql(
        "SELECT max((SELECT count(*) FROM runs b WHERE b.started_at<=a.started_at "
        "AND b.finished_at>a.started_at)) FROM runs a"
    )[0][0]
    assert overlap == size
    times = h.sql(
        "SELECT avg(extract(epoch FROM started_at-enqueued_at)),"
        "max(extract(epoch FROM started_at-enqueued_at)) FROM runs"
    )[0]
    print(
        json.dumps(
            {
                "workers": size,
                "runs": count,
                "avg_queue_seconds": float(times[0]),
                "max_queue_seconds": float(tuple(times)[1]),
            }
        )
    )
    wait(lambda: workers.pending() == 0, timeout=30)
    assert not labelled_containers()
