"""The runs suite on real containers (``-m integration``; `make integration-runs`).

Runs go through the real API, the real ``RunExecutor``, the real compiler image and a real
sandbox pair (``aiplc/sandbox`` driver plus the pinned OpenPLC runtime). They need Docker,
``make compiler-image``, ``make sandbox-image`` and the runtime image pulled, plus Postgres and
Redis like the rest of the API tests. Every test ends with no sandbox container left behind.
"""

from __future__ import annotations

import os
import subprocess
from collections.abc import Iterator
from contextlib import AbstractContextManager
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine

from aiplc_core.kernel.config import Settings
from aiplc_core.modules import runs
from aiplc_core.modules.runs.sandbox import LABEL_INSTALLATION, LABEL_RUN
from aiplc_plc.compiler import WARM_UP_SOURCE, CompiledProgram, CompilerService
from aiplc_plc.sandbox import DockerContainerRunner

from ....conftest import make_settings
from ..conftest import RunsHarness, build_runs

type RealRuns = RunsHarness[runs.SandboxManager]
DOCKER = Settings().docker_binary


def sandbox_config(settings: Settings) -> runs.SandboxConfig:
    return runs.SandboxConfig(
        installation=runs.installation_id(settings.database_url),
        docker_binary=settings.docker_binary,
        driver_image=settings.sandbox_image,
        runtime_image=settings.plc_runtime_image,
        driver_memory_mb=settings.sandbox_driver_memory_mb,
        runtime_memory_mb=settings.sandbox_runtime_memory_mb,
        cpus=settings.sandbox_cpus,
        # VFS copies a full image per container on some cloud hosts.
        start_timeout_seconds=float(os.getenv("AIPLC_TEST_SANDBOX_START_SECONDS", "30")),
    )


def confirm_and_start(
    real_runs: RealRuns, client: TestClient, message: str, plant: str | None
) -> str:
    """Let the scripted model write the specification, confirm it and start an agent run."""
    settings = real_runs.harness.settings
    live = not settings.ai_fake
    settings.ai_fake = True
    route = f"/v1/projects/{real_runs.project(client)}/spec"
    for revision, text in enumerate((message, "Yes")):
        body = {"revision": revision, "message": text, "plant_id": plant}
        stream = client.post(route + "/messages", json=body)
        assert '"done"' in stream.text, stream.text
    version = client.post(route + "/confirm", json={"revision": 2})
    assert version.status_code == 200, version.text
    settings.ai_fake = not live
    response = client.post(
        "/v1/runs",
        json={"mode": "agent", "spec_version_id": version.json()["id"], "plant_id": plant},
    )
    assert response.status_code == 202, response.text
    return str(response.json()["id"])


def docker(*args: str, check: bool = False) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603 - fixed argument list, no shell
        [DOCKER, *args], capture_output=True, text=True, check=check
    )


_own = {"installation": ""}


def labelled_containers() -> list[str]:
    """The test installation's sandboxes; a real run on this machine is not ours to judge."""
    own = f"label={LABEL_INSTALLATION}={_own['installation']}"
    ids = docker("ps", "-aq", "--filter", f"label={LABEL_RUN}", "--filter", own, check=True)
    return ids.stdout.split()


@pytest.fixture(scope="session", autouse=True)
def _images() -> None:
    settings = Settings()
    for image in (settings.sandbox_image, settings.compiler_image, settings.plc_runtime_image):
        if docker("image", "inspect", image).returncode != 0:
            pytest.fail(
                f"{image} is missing: run `make compiler-image sandbox-image` and pull the "
                "runtime image (`make plc-up` does).",
                pytrace=False,
            )
    # As the run worker does at startup: the first compile on a fresh machine can pass the limit.
    runner = DockerContainerRunner(settings.docker_binary)
    if "AIPLC_TEST_SANDBOX_START_SECONDS" in os.environ:
        # VFS copies the image even for the initial bundle. Apply the same bounded
        # test timeout as open_real_runs, keeping the same source and sandbox.
        compiler = CompilerService(
            runner,
            image=settings.compiler_image,
            timeout_seconds=settings.compile_test_timeout_seconds,
        )
        assert isinstance(compiler.compile_for_runtime(WARM_UP_SOURCE), CompiledProgram)
    else:
        CompilerService(runner, image=settings.compiler_image).warm_up()


@pytest.fixture(autouse=True)
def no_leaked_containers(database_url: str) -> Iterator[None]:
    """Each test starts clean and must leave no sandbox container behind."""
    _own["installation"] = runs.installation_id(database_url)
    stale = labelled_containers()
    if stale:
        docker("rm", "-f", *stale)
    yield
    leaked = labelled_containers()
    if leaked:
        docker("rm", "-f", *leaked)
    assert leaked == [], f"sandbox containers left behind: {leaked}"


def open_real_runs(db: Engine, settings: Settings) -> AbstractContextManager[RealRuns]:
    # The compiler timeout also covers Docker image copying. Use the existing
    # bounded test timeout on slow hosts, without changing production settings.
    if "AIPLC_TEST_SANDBOX_START_SECONDS" in os.environ:
        settings = settings.model_copy(
            update={"compile_timeout_seconds": settings.compile_test_timeout_seconds}
        )
    sandboxes = runs.SandboxManager(sandbox_config(settings))
    config = runs.ExecutorConfig(
        worker_id="integration-worker",
        worker_version="0.0.0-test",
        runtime_image=settings.plc_runtime_image,
        sandbox_image=settings.sandbox_image,
        heartbeat_seconds=2,
        cancel_poll_seconds=0.5,
    )
    return build_runs(
        db,
        settings,
        sandboxes,
        config,
        lambda modules: modules.toolchain.compiler.compile_for_runtime,
        sandbox_image_ref=lambda: sandboxes.image_reference(settings.sandbox_image),
    )


@pytest.fixture
def real_runs(db: Engine, database_url: str, redis_url: str) -> Iterator[RealRuns]:
    """The reference plants as committed (full scenarios, real time)."""
    with open_real_runs(db, make_settings(database_url, redis_url)) as opened:
        yield opened


@pytest.fixture
def short_real_runs(
    db: Engine, database_url: str, redis_url: str, plants_dir: Path
) -> Iterator[RealRuns]:
    """The motor plant cut to two 5 s scenarios (``plants_dir``), for lifecycle tests."""
    with open_real_runs(db, make_settings(database_url, redis_url)) as opened:
        yield opened
