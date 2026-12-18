"""Create demo data for local development: ``make seed`` (``uv run python -m aiplc_api.seed``).

Idempotent: running it again changes nothing that already exists. Refused in production.

- A verified demo user, ``demo@zoralogic.example``. The password comes from
  ``AIPLC_SEED_PASSWORD``; without it a random one is generated and printed once.
- The user's personal organisation, and a team organisation they own.
- A pending invitation to the team for ``teammate@zoralogic.example`` (its link is printed once).
- Demo projects in both organisations, one of them archived.

Writes go straight to the database (no rate limits, no emails), through the same models and
password hasher the API uses.
"""

from __future__ import annotations

import asyncio
import os
import secrets
import sys
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.config import Settings, get_settings
from aiplc_core.kernel.crypto import hash_token, new_token
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.kernel.db.engine import create_engine, create_session_factory
from aiplc_core.modules.identity import PasswordHasher, User, check_password, normalize_email
from aiplc_core.modules.organizations import INVITATION_LIFETIME, Membership, Organization, Role
from aiplc_core.modules.organizations.models import Invitation
from aiplc_core.modules.projects.models import Project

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
    ("Wastewater treatment rig", "The reference plant: inlet pump, aeration, clarifier, dosing."),
    ("Old pump station", "Superseded by the treatment rig."),
]


def _password() -> tuple[str, bool]:
    supplied = os.environ.get("AIPLC_SEED_PASSWORD", "").strip()
    if supplied:
        problem = check_password(supplied, email=DEMO_EMAIL)
        if problem is not None:
            raise SystemExit(f"AIPLC_SEED_PASSWORD is not accepted: {problem.message}")
        return supplied, False
    return secrets.token_urlsafe(12), True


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


def main() -> None:
    for line in asyncio.run(seed(get_settings())):
        sys.stdout.write(line + "\n")


if __name__ == "__main__":
    main()
