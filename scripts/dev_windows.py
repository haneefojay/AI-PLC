"""Start the Windows development stack from dev.bat."""

import asyncio
import contextlib
import json
import os
import secrets
import socket
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

import httpx2
from dotenv import dotenv_values

from aiplc_core.kernel.config import Settings
from aiplc_plc.pins import COMPILER_IMAGE, RUNTIME_IMAGE

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
PYTHON = sys.executable
RUNNING = ROOT / "var/windows-dev.running"


def docker(*args: str) -> str:
    return subprocess.check_output(  # noqa: S603
        ["docker", *args],  # noqa: S607
        text=True,
        encoding="utf-8",
    ).strip()


def database_url() -> str:
    env = ROOT / ".env"
    if not env.exists():
        password = secrets.token_hex(24)
        template = (ROOT / ".env.example").read_text(encoding="utf-8")
        with env.open("x", encoding="utf-8") as file:
            file.write(
                template.replace("POSTGRES_PASSWORD=\n", f"POSTGRES_PASSWORD={password}\n").replace(
                    "<POSTGRES_PASSWORD>", password
                )
            )

    # Keep an existing standalone development database when explicitly selected.
    container = dotenv_values(env).get("WINDOWS_POSTGRES_CONTAINER")
    services = ["redis", "mailpit"]
    if container:
        docker("start", "--", container)
        for _ in range(30):
            if (
                subprocess.run(  # noqa: S603
                    ["docker", "exec", "--", container, "pg_isready", "-U", "aiplc"],  # noqa: S607
                    stdout=subprocess.DEVNULL,
                ).returncode
                == 0
            ):
                break
            time.sleep(1)
        else:
            raise SystemExit("The selected PostgreSQL container did not become ready.")
    else:
        services.append("postgres")
    docker("compose", "up", "-d", "--wait", *services)
    container = container or docker("compose", "ps", "-q", "postgres")
    info = json.loads(docker("inspect", "--type", "container", "--", container))[0]
    binding = info["NetworkSettings"]["Ports"]["5432/tcp"][0]
    if binding["HostIp"] != "127.0.0.1":
        raise SystemExit("Expected a local PostgreSQL port bound to 127.0.0.1.")
    config = dict(item.split("=", 1) for item in info["Config"]["Env"])
    password = quote(config["POSTGRES_PASSWORD"], safe="")
    return f"postgresql+psycopg://aiplc:{password}@127.0.0.1:{binding['HostPort']}/aiplc"


def prepare_images(sandbox: str) -> None:
    for image, args in [
        (COMPILER_IMAGE, ["build", "-t", COMPILER_IMAGE, "infra/images/strucpp"]),
        (sandbox, ["build", "-f", "infra/images/sandbox/Dockerfile", "-t", sandbox, "."]),
        (RUNTIME_IMAGE, ["pull", RUNTIME_IMAGE]),
    ]:
        if subprocess.run(  # noqa: S603
            ["docker", "image", "inspect", image],  # noqa: S607
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ).returncode:
            print(f"Preparing {image}", flush=True)
            subprocess.run(["docker", *args], check=True)  # noqa: S603, S607


def check_processes(children: list[subprocess.Popen]) -> None:
    for child in children:
        if child.poll() is not None:
            raise SystemExit(f"Process {child.args} exited with code {child.returncode}.")


def serve() -> None:
    for port in (3000, 8000):
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                raise SystemExit(f"Port {port} is in use. Stop the previous dev server first.")

    url = database_url()
    sandbox = Settings.model_fields["sandbox_image"].default
    prepare_images(sandbox)
    env = dict(
        os.environ,
        AIPLC_DATABASE_URL=url,
        # Docker Desktop cold starts can exceed the normal ten-second compile limit.
        AIPLC_COMPILE_TIMEOUT_SECONDS="45",
        AIPLC_REDIS_URL="redis://127.0.0.1:6379/0",
        AIPLC_SMTP_HOST="127.0.0.1",
        AIPLC_COMPILER_IMAGE=COMPILER_IMAGE,
        AIPLC_PLC_RUNTIME_IMAGE=RUNTIME_IMAGE,
        AIPLC_SANDBOX_IMAGE=sandbox,
    )
    subprocess.run([PYTHON, __file__, "migrate"], check=True, env=env)  # noqa: S603
    RUNNING.parent.mkdir(exist_ok=True)
    RUNNING.touch()
    children = []
    try:
        # Blocking stream reads can outlast Redis's five-second client timeout while
        # Docker Desktop and Next.js warm up. Keep the API's shorter timeout.
        worker_env = dict(env, AIPLC_REDIS_URL=env["AIPLC_REDIS_URL"] + "?socket_timeout=30")
        for role in ("jobs", "runs", "api"):
            role_env = env if role == "api" else worker_env
            children.append(subprocess.Popen([PYTHON, __file__, role], env=role_env))  # noqa: S603
        children.append(
            subprocess.Popen(
                ["node", "node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1"],  # noqa: S607
                cwd=WEB,
                env=dict(os.environ, AIPLC_API_ORIGIN="http://127.0.0.1:8000"),
            )
        )
        for _ in range(90):
            check_processes(children)
            try:
                if not RUNNING.exists():
                    return
                response = httpx2.get("http://127.0.0.1:3000/api/ready", timeout=3, trust_env=False)
                if response.status_code == 200 and response.json() == {
                    "status": "ready",
                    "checks": {"database": "ok", "redis": "ok"},
                }:
                    break
            except httpx2.RequestError:
                pass
            time.sleep(1)
        else:
            raise SystemExit("Readiness failed. Check database, Redis and API output above.")
        print("Zoralogic ready at http://localhost:3000 (Ctrl+C to stop)", flush=True)
        while RUNNING.exists():
            check_processes(children)
            time.sleep(1)
    finally:
        RUNNING.unlink(missing_ok=True)
        for child in reversed(children):
            if child.poll() is None:
                subprocess.run(  # noqa: S603
                    ["taskkill", "/T", "/F", "/PID", str(child.pid)],  # noqa: S607
                    check=False,
                )


# Taskiq uses asyncio.new_event_loop() in spawned workers, which re-import this script.
# Psycopg needs socket readers and Docker needs subprocess pipes. Winloop supports both.
if __name__ in ("__main__", "__mp_main__"):
    import winloop

    asyncio.set_event_loop_policy(winloop.EventLoopPolicy())

if __name__ == "__main__":
    if len(sys.argv) == 1:
        with contextlib.suppress(KeyboardInterrupt):
            serve()
    elif sys.argv[1] == "stop":
        RUNNING.unlink(missing_ok=True)
    elif sys.argv[1] == "migrate":
        from alembic import command
        from alembic.config import Config

        os.chdir(ROOT / "packages/core")
        command.upgrade(Config("alembic.ini"), "head")
    elif sys.argv[1] == "api":
        import uvicorn

        uvicorn.run("aiplc_api.main:app", loop="winloop:new_event_loop")
    else:
        from aiplc_worker.__main__ import main

        sys.exit(main([] if sys.argv[1] == "jobs" else ["runs"]))
