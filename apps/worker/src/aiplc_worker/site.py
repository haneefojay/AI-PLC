"""The site worker of the machine at the rig (ADR-0021, docs/specs/deploy-protocol.md section 8).

- ``python -m aiplc_worker site`` deploys approved programs, stops them and reports the rig's state.
- ``python -m aiplc_worker site-check`` says what is not ready, and changes nothing.

It is no Taskiq worker: it reads what to do from the database, so that a stop never waits in a
queue. It is the only process that talks to the runtime at the rig.
"""

from __future__ import annotations

import asyncio
import signal
import socket
import sys
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import text

from aiplc_core.kernel.app import Kernel, build_kernel
from aiplc_core.kernel.config import Settings, get_settings
from aiplc_core.kernel.logging import configure_logging, get_logger
from aiplc_core.modules import Modules, build_modules, deployments
from aiplc_plc.errors import PlcError
from aiplc_plc.runtime import OpenPlcV4Adapter, tls_verification
from aiplc_simulator.target import parse_board_link

#: How far this machine's clock may be from the database's before the check complains. A sign-in
#: code is accepted for about 30 seconds.
MAX_CLOCK_DIFFERENCE_SECONDS = 5.0


def missing_settings(settings: Settings) -> list[str]:
    """The settings that a site needs and that are not set, or cannot be read."""
    needed = {
        "AIPLC_SITE_ID": settings.site_id,
        "AIPLC_SITE_RUNTIME_URL": settings.site_runtime_url,
        "AIPLC_SITE_RUNTIME_PASSWORD": settings.site_runtime_password,
        "AIPLC_SITE_RUNTIME_CA_FILE": settings.site_runtime_ca_file,
        "AIPLC_SITE_BOARD_LINK": settings.site_board_link,
    }
    found = [f"{name} is not set." for name, value in needed.items() if value is None]
    ca_file = settings.site_runtime_ca_file
    if ca_file is not None and not ca_file.is_file():
        found.append(f"AIPLC_SITE_RUNTIME_CA_FILE: there is no file {ca_file}.")
    if settings.site_board_link is not None:
        try:
            parse_board_link(settings.site_board_link)
        except ValueError as error:
            found.append(f"AIPLC_SITE_BOARD_LINK: {error}")
    return found


def site_runtime(settings: Settings) -> OpenPlcV4Adapter:
    password = settings.site_runtime_password
    if settings.site_runtime_url is None or password is None:
        raise RuntimeError("the settings of the runtime at the rig are missing")
    return OpenPlcV4Adapter(
        settings.site_runtime_url,
        username=settings.site_runtime_username,
        password=password.get_secret_value(),
        image=settings.plc_runtime_image,
        verify=tls_verification(settings.site_runtime_ca_file, verify=True),
    )


@dataclass(frozen=True)
class Site:
    kernel: Kernel
    modules: Modules
    runtime: OpenPlcV4Adapter
    worker: deployments.SiteWorker


@asynccontextmanager
async def open_site(settings: Settings) -> AsyncGenerator[Site]:
    if settings.site_id is None or settings.site_board_link is None:
        raise RuntimeError("the settings of the site are missing")
    kernel = build_kernel(settings)
    modules = build_modules(kernel)
    try:
        async with site_runtime(settings) as runtime:
            worker = deployments.SiteWorker(
                site_id=settings.site_id,
                board_link=settings.site_board_link,
                engine=kernel.engine,
                session_factory=kernel.session_factory,
                service=modules.deployments.deployments,
                runs=modules.runs,
                plants=modules.plants.registry,
                runtime=runtime,
                compile_program=modules.toolchain.compiler.compile_for_runtime,
            )
            yield Site(kernel, modules, runtime, worker)
    finally:
        await kernel.redis.aclose()
        await kernel.engine.dispose()


async def _serve(settings: Settings) -> int:
    log = get_logger("aiplc.site")
    async with open_site(settings) as site:
        task = asyncio.create_task(site.worker.serve())
        loop = asyncio.get_running_loop()
        for name in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(name, task.cancel)
        try:
            await site.worker.prepare()
        except PlcError as error:  # it is tried again when a program has to be cleared
            log.warning("site.not_prepared", reason=str(error))
        log.info("site.ready", site=settings.site_id)
        try:
            await task
        except deployments.SiteLockedError as error:
            print(error, file=sys.stderr)
            return 1
        except asyncio.CancelledError:
            log.info("site.ended")  # the program on the rig runs on
        finally:
            await site.worker.release()
    return 0


def serve() -> int:
    settings = get_settings()
    configure_logging(settings.log_level, json=settings.is_production)
    missing = missing_settings(settings)
    if missing:
        print("\n".join(missing), file=sys.stderr)
        return 2
    return asyncio.run(_serve(settings))


# --- check ----------------------------------------------------------------------------------


async def _reach_board(link: str) -> str:
    where = parse_board_link(link)
    if isinstance(where, str):
        return f"-- Board: {where}, seen by the runtime only. Its state shows after a deployment."
    try:
        with await asyncio.to_thread(socket.create_connection, where, 3):
            return f"ok Board: something listens at {where[0]}:{where[1]}."
    except OSError:
        return f"-- Board: {where[0]}:{where[1]} does not answer from here. The runtime may see it."


async def check_site(settings: Settings) -> list[str]:
    """One line for each check. A line that starts with ``!!`` is a problem."""
    lines = [f"!! {problem}" for problem in missing_settings(settings)]
    if lines or settings.site_id is None or settings.site_board_link is None:
        return lines
    if settings.site_web_secret is None:
        lines.append("!! AIPLC_SITE_WEB_SECRET is not set, so nothing can be approved here.")
    async with open_site(settings) as site:
        try:
            version = await site.runtime.version()
            state = (await site.runtime.status()).state
            lines.append(f"ok Runtime: {version}, {state.value.lower()}.")
        except PlcError as error:
            lines.append(f"!! Runtime: {error}")
        lines.append(await _reach_board(settings.site_board_link))
        try:
            await site.worker.prepare()
            lines.append("ok Compiler: it works.")
        except PlcError as error:
            lines.append(f"!! Compiler: {error}")
        async with site.kernel.session_factory() as db:
            before = datetime.now(UTC)
            now = await db.scalar(text("SELECT clock_timestamp()"))
            service = site.modules.deployments.deployments
            target = await service.site_target(db, settings.site_id)
            if target is None:
                lines.append(f"-- Target: none is registered for the site {settings.site_id!r}.")
            else:
                view = await service.target(db, target.organization_id, target.id)
                blank = view.profile.blank_values()
                name = f"{view.profile.name}, version {view.version.version}"
                if blank and view.profile.board.type != "simulated":
                    lines.append(f"!! Target: {name}, has {len(blank)} blank values.")
                else:
                    lines.append(f"ok Target: {name}.")
        difference = abs((now - before).total_seconds()) if now else 0.0
        if difference > MAX_CLOCK_DIFFERENCE_SECONDS:
            lines.append(f"!! Clock: {difference:.0f} s away from the database's clock.")
        local = datetime.now().astimezone()
        lines.append(
            f"-- Clock: {local:%H:%M:%S} ({local:%Z}). Compare it with the phone that makes the"
            " sign-in codes: codes fail when they differ by more than 30 seconds."
        )
    return lines


def check() -> int:
    settings = get_settings()
    configure_logging("ERROR", json=False)
    lines = asyncio.run(check_site(settings))
    print("\n".join(lines))
    return 1 if any(line.startswith("!!") for line in lines) else 0
