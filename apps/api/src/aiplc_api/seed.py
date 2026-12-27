"""Create demo data for local development: ``make seed`` (``uv run python -m aiplc_api.seed``).

Idempotent: running it again changes nothing that already exists. Refused in production.

- A verified demo user, ``demo@zoralogic.example``. The password comes from
  ``AIPLC_SEED_PASSWORD``; without it a random one is generated and printed once.
- The user's personal organisation, and a team organisation they own.
- A pending invitation to the team for ``teammate@zoralogic.example`` (its link is printed once).
- Demo projects in both organisations, one of them archived.
- A "Motor start/stop" and a "Wastewater treatment (SBR)" project, each with two saved program
  versions (the reference plant's golden program and one of its known-bad programs) and a
  verification run of each, queued on the run stream. The run worker (``make worker``) executes
  them for real: the golden run ends ``passed`` and the known-bad run ``failed``. Nothing about a
  run's outcome is written here. So all of them can wait in the queue together, the demo user's
  concurrent-run limit is raised to their number. The demonstration opens with the wastewater
  project (docs/guides/demo.md).
- The reference plants' golden ladders and the batch mixer example as ladder programs, without a
  run, in a "Ladder examples" project.

Accounts, organisations and projects go straight to the database (no rate limits, no emails),
through the same models and password hasher the API uses. Programs and runs go through the runs
module's services, like the API.
"""

from __future__ import annotations

import asyncio
import json
import os
import secrets
import sys
import time
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from pyotp.totp import TOTP
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import Settings, get_settings
from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.db.engine import create_engine, create_session_factory
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules import Modules, build_modules, register_jobs
from aiplc_core.modules.admin import seed_staff
from aiplc_core.modules.identity import PasswordHasher, User, check_password, normalize_email
from aiplc_core.modules.organizations import INVITATION_LIFETIME, Membership, Organization, Role
from aiplc_core.modules.organizations.models import Invitation
from aiplc_core.modules.projects.models import Project
from aiplc_core.modules.runs import Outbox
from aiplc_core.modules.usage import LimitScope, UsageKey
from aiplc_ladder import parse_ladder

ROOT = Path(__file__).resolve().parents[4]
DEMO_EMAIL = "demo@zoralogic.example"
DEMO_NAME = "Demo Engineer"
TEAMMATE_EMAIL = "teammate@zoralogic.example"
TEAM_NAME = "Demo Water Works"
PERSONAL_PROJECTS: list[tuple[str, str | None]] = [
    (
        "Tank fill and drain",
        "Two-level tank with a fill valve, a drain pump and high/low switches.",
    ),
    ("Conveyor sorter", None),
]
TEAM_PROJECTS: list[tuple[str, str | None]] = [
    ("Wastewater treatment rig", "The reference plant: feed, aerate, settle, decant and desludge."),
    ("Old pump station", "Superseded by the treatment rig."),
]


@dataclass(frozen=True)
class RunDemo:
    """A project with hand-written programs of a reference plant and a run of each."""

    project: str
    description: str
    plant: str
    #: (file in the plant's directory, version label); runs are created in this order.
    programs: tuple[tuple[str, str], ...]


RUN_DEMOS: tuple[RunDemo, ...] = (
    RunDemo(
        project="Wastewater treatment (SBR)",
        description="The wastewater reference plant: a passed and a failed run.",
        plant="wastewater-sbr",
        programs=(
            ("golden.st", "Golden program"),
            ("known-bad/sensor-always-trusted.st", "Known-bad: turbidity sensor always trusted"),
        ),
    ),
    RunDemo(
        project="Motor start/stop",
        description="The motor start/stop reference plant: a passed and a failed run.",
        plant="motor-start-stop",
        programs=(
            ("golden.st", "Golden program"),
            ("known-bad/no-latch.st", "Known-bad: no latch"),
        ),
    ),
)

LADDER_PROJECT = "Ladder examples"
# (file from the repository root, version label).
LADDER_PROGRAMS: list[tuple[str, str]] = [
    ("plants/motor-start-stop/golden.ladder.json", "Motor start/stop"),
    ("plants/tank-fill-drain/golden.ladder.json", "Tank fill and drain"),
    ("plants/wastewater-sbr/golden.ladder.json", "Wastewater treatment (SBR)"),
    ("schemas/examples/ladder/valid-batch-mixer.json", "Batch mixer: a sequence of steps"),
]


def _password() -> tuple[str, bool]:
    supplied = os.environ.get("AIPLC_SEED_PASSWORD", "").strip()
    if supplied:
        problem = check_password(supplied, email=DEMO_EMAIL)
        if problem is not None:
            raise SystemExit(f"AIPLC_SEED_PASSWORD is not accepted: {problem.message}")
        return supplied, False
    return secrets.token_urlsafe(12), True


async def _personal_organization(db: AsyncSession, user: User | None) -> Organization | None:
    if user is None:
        return None
    return await db.scalar(
        select(Organization)
        .join(Membership, Membership.organization_id == Organization.id)
        .where(Membership.user_id == user.id, Organization.personal.is_(True))
    )


async def _ensure_projects(
    db: AsyncSession,
    organization: Organization,
    user: User,
    projects: Sequence[tuple[str, str | None]],
) -> int:
    existing = set(
        await db.scalars(select(Project.name).where(Project.organization_id == organization.id))
    )
    created = 0
    for name, description in projects:
        if name in existing:
            continue
        project = Project(
            organization_id=organization.id,
            name=name,
            description=description,
            created_by_user_id=user.id,
        )
        if name.startswith("Old "):
            project.archived_at = utcnow()
        db.add(project)
        created += 1
    return created


async def seed(settings: Settings) -> list[str]:
    """Create what is missing; returns lines to print."""
    if settings.is_production:
        raise SystemExit("The seed script does not run in production.")
    lines: list[str] = []
    engine = create_engine(settings)
    try:
        async with create_session_factory(engine)() as db:
            user = await db.scalar(
                select(User).where(User.email_normalized == normalize_email(DEMO_EMAIL))
            )
            if user is None:
                password, generated = _password()
                user = User(
                    email=DEMO_EMAIL,
                    email_normalized=normalize_email(DEMO_EMAIL),
                    display_name=DEMO_NAME,
                    password_hash=PasswordHasher().hash(password),
                    email_verified_at=utcnow(),
                )
                db.add(user)
                personal = Organization(name=DEMO_NAME, personal=True)
                db.add(personal)
                await db.flush()
                db.add(Membership(organization_id=personal.id, user_id=user.id, role=Role.OWNER))
                user.last_active_organization_id = personal.id
                shown = password if generated else "(from AIPLC_SEED_PASSWORD)"
                lines.append(f"Demo user: {DEMO_EMAIL}  password: {shown}")
                if generated:
                    lines.append("The password is shown only now. Re-create the user to change it.")
                await db.flush()
            else:
                lines.append(f"Demo user {DEMO_EMAIL} already exists; left unchanged.")

            personal = await db.scalar(
                select(Organization)
                .join(Membership, Membership.organization_id == Organization.id)
                .where(Membership.user_id == user.id, Organization.personal.is_(True))
            )
            team = await db.scalar(
                select(Organization)
                .join(Membership, Membership.organization_id == Organization.id)
                .where(
                    Membership.user_id == user.id,
                    Organization.personal.is_(False),
                    Organization.name == TEAM_NAME,
                )
            )
            if team is None:
                team = Organization(name=TEAM_NAME, personal=False)
                db.add(team)
                await db.flush()
                db.add(Membership(organization_id=team.id, user_id=user.id, role=Role.OWNER))
                await db.flush()
                lines.append(f"Team organisation: {TEAM_NAME}")

            pending = await db.scalar(
                select(Invitation.id).where(
                    Invitation.organization_id == team.id,
                    Invitation.email_normalized == normalize_email(TEAMMATE_EMAIL),
                    Invitation.accepted_at.is_(None),
                    Invitation.revoked_at.is_(None),
                    Invitation.expires_at > utcnow(),
                )
            )
            if pending is None:
                token = new_token()
                db.add(
                    Invitation(
                        organization_id=team.id,
                        email=TEAMMATE_EMAIL,
                        email_normalized=normalize_email(TEAMMATE_EMAIL),
                        role=Role.MEMBER,
                        token_hash=hash_token(token),
                        invited_by_user_id=user.id,
                        expires_at=utcnow() + INVITATION_LIFETIME,
                    )
                )
                base = settings.web_base_url.rstrip("/")
                lines.append(
                    f"Invitation for {TEAMMATE_EMAIL}: {base}/invitations/accept#token={token}"
                )

            created = 0
            if personal is not None:
                created += await _ensure_projects(db, personal, user, PERSONAL_PROJECTS)
            created += await _ensure_projects(db, team, user, TEAM_PROJECTS)
            lines.append(f"Projects created: {created}")
            await db.commit()
    finally:
        await engine.dispose()
    return lines


async def seed_ladders(settings: Settings) -> list[str]:
    """Ladder programs for the ladder view, saved through the runs module like the API does."""
    kernel = build_kernel(settings)
    register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
    modules = build_modules(kernel)
    await kernel.startup()
    try:
        async with kernel.session_factory() as db:
            user = await db.scalar(
                select(User).where(User.email_normalized == normalize_email(DEMO_EMAIL))
            )
            personal = await _personal_organization(db, user)
            if user is None or personal is None:
                return ["The demo user has no personal organisation; no ladder programs saved."]
            exists = await db.scalar(
                select(Project.id).where(
                    Project.organization_id == personal.id, Project.name == LADDER_PROJECT
                )
            )
            if exists is not None:
                return [f"Project {LADDER_PROJECT!r} already exists; left unchanged."]
            project = Project(
                organization_id=personal.id,
                name=LADDER_PROJECT,
                description="Reference programs written in ladder.",
                created_by_user_id=user.id,
            )
            db.add(project)
            await db.flush()
            for file, label in LADDER_PROGRAMS:
                ladder = parse_ladder(json.loads((ROOT / file).read_text(encoding="utf-8")))
                await modules.runs.programs.save(
                    db, personal.id, project.id, ladder=ladder, label=label, created_by=user.id
                )
            await db.commit()
    finally:
        await kernel.shutdown()
    return [f"Project {LADDER_PROJECT!r}: {len(LADDER_PROGRAMS)} ladder programs."]


async def seed_runs(settings: Settings) -> list[str]:
    """The demo verification runs, queued through the runs module (see the module docstring)."""
    kernel = build_kernel(settings)
    register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
    modules = build_modules(kernel)
    await kernel.startup()
    try:
        async with kernel.session_factory() as db:
            user = await db.scalar(
                select(User).where(User.email_normalized == normalize_email(DEMO_EMAIL))
            )
            personal = await _personal_organization(db, user)
            if user is None or personal is None:
                return ["The demo user has no personal organisation; no demo runs queued."]
            existing = set(
                await db.scalars(select(Project.name).where(Project.organization_id == personal.id))
            )
            lines = [
                f"Project {demo.project!r} already exists; its runs are left unchanged."
                for demo in RUN_DEMOS
                if demo.project in existing
            ]
            new = [demo for demo in RUN_DEMOS if demo.project not in existing]
            if not new:
                return lines
            await modules.usage.usage.set_limit(
                db,
                UsageKey.RUNS_CONCURRENT,
                scope=LimitScope.USER,
                subject_id=user.id,
                value=sum(len(demo.programs) for demo in RUN_DEMOS),
                reason="Seed: the demo runs are queued together",
            )
            uow = UnitOfWork(session=db, queue=kernel.jobs)
            outbox = Outbox()
            for demo in new:
                await _queue_demo(uow, outbox, modules, personal, user, demo)
                lines.append(
                    f"Project {demo.project!r}: {len(demo.programs)} demo runs queued "
                    "(golden and known-bad)."
                )
            await uow.commit()
        await outbox.publish(kernel.redis)
    finally:
        await kernel.shutdown()
    return [
        *lines,
        "Start the run worker to execute them: make worker (needs make compiler-image "
        "sandbox-image and the runtime image).",
    ]


async def _queue_demo(
    uow: UnitOfWork,
    outbox: Outbox,
    modules: Modules,
    organization: Organization,
    user: User,
    demo: RunDemo,
) -> None:
    db = uow.session
    project = Project(
        organization_id=organization.id,
        name=demo.project,
        description=demo.description,
        created_by_user_id=user.id,
    )
    db.add(project)
    await db.flush()
    plant = modules.plants.registry.get(demo.plant)
    if plant.directory is None:
        raise SystemExit(f"The {demo.plant} plant has no directory.")
    for file, label in demo.programs:
        source = (plant.directory / file).read_text(encoding="utf-8")
        program, _ = await modules.runs.programs.save(
            db, organization.id, project.id, source=source, label=label, created_by=user.id
        )
        await modules.runs.runs.create(
            uow,
            outbox,
            RequestMeta(user_agent="aiplc_api.seed"),
            organization_id=organization.id,
            user_id=user.id,
            program_id=program.id,
            plant_id=demo.plant,
            seed=0,
        )


async def seed_platform(settings: Settings) -> list[str]:
    """Create separate staff identities. Never promote a pre-existing account."""
    if settings.env.value != "development":
        return []
    kernel = build_kernel(settings)
    register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
    identity = build_modules(kernel).identity
    await kernel.startup()
    lines: list[str] = []
    try:
        async with kernel.session_factory() as db:
            uow = UnitOfWork(db, kernel.jobs)
            for name in ("administrator", "support", "suspended"):
                email = f"{name}@zoralogic.example"
                if await identity.accounts.user_by_email(db, email):
                    continue
                password, generated = _password()
                user = User(
                    email=email,
                    email_normalized=email,
                    display_name=name.title(),
                    password_hash=PasswordHasher().hash(password),
                    email_verified_at=utcnow(),
                )
                org = Organization(name=f"{name.title()} sample", personal=True)
                db.add_all([user, org])
                await db.flush()
                db.add(Membership(user_id=user.id, organization_id=org.id, role=Role.OWNER))
                user.last_active_organization_id = org.id
                if name == "suspended":
                    user.suspended_at = org.suspended_at = utcnow()
                    user.suspension_reason = org.suspension_reason = "Development example"
                    continue
                setup = await identity.mfa.begin_setup(db, user)
                if not setup:
                    raise RuntimeError("Expected a new account.")
                code = TOTP(setup.secret).at(time.time() - 30)
                if not await identity.mfa.confirm_setup(db, user.id, code):
                    raise RuntimeError("Seed code expired. Repeat the seed command.")
                await seed_staff(uow, kernel, identity, user.id, name)
                lines.append(
                    f"{email} password: {password if generated else '(from AIPLC_SEED_PASSWORD)'}"
                )
                lines.append(f"AIPLC_SEED_{name.upper()}_TOTP={setup.secret}")
            await uow.commit()
        return lines
    finally:
        await kernel.shutdown()


def main() -> None:
    settings = get_settings()
    lines = asyncio.run(seed(settings))
    lines += asyncio.run(seed_ladders(settings))
    lines += asyncio.run(seed_runs(settings))
    lines += asyncio.run(seed_platform(settings))
    for line in lines:
        sys.stdout.write(line + "\n")


if __name__ == "__main__":
    main()
