"""The API's long-lived services, built once per application and closed at shutdown."""

from __future__ import annotations

from dataclasses import dataclass

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from aiplc_core.config import Settings
from aiplc_core.crypto import SecretBox
from aiplc_core.db import create_engine, create_session_factory
from aiplc_core.identity.accounts import AccountService
from aiplc_core.identity.mfa import MfaService
from aiplc_core.identity.passwords import PasswordHasher
from aiplc_core.identity.sessions import SessionService
from aiplc_core.jobs import TaskiqJobQueue, create_redis_queue
from aiplc_core.logging import get_logger
from aiplc_core.projects import ProjectService
from aiplc_core.ratelimit import RateLimiter
from aiplc_core.registry import register_jobs
from aiplc_core.tenancy import InvitationService, MembershipService, OrganizationService

log = get_logger("aiplc.api.services")


@dataclass
class Services:
    settings: Settings
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]
    redis: Redis
    limiter: RateLimiter
    queue: TaskiqJobQueue
    box: SecretBox
    sessions: SessionService
    mfa: MfaService
    accounts: AccountService
    organizations: OrganizationService
    memberships: MembershipService
    invitations: InvitationService
    projects: ProjectService

    async def startup(self) -> None:
        try:
            await self.queue.startup()
        except Exception as exc:  # Redis down: /health still answers; /ready reports it
            log.error("queue.startup_failed", error=type(exc).__name__)

    async def shutdown(self) -> None:
        try:
            await self.queue.shutdown()
        finally:
            await self.redis.aclose()
            await self.engine.dispose()


def build_services(settings: Settings, *, queue: TaskiqJobQueue | None = None) -> Services:
    engine = create_engine(settings)
    redis: Redis = Redis.from_url(settings.redis_url)  # pyright: ignore[reportUnknownMemberType]
    limiter = RateLimiter(redis)
    box = SecretBox.from_settings(settings)
    if queue is None:
        queue = create_redis_queue(settings)
        register_jobs(queue)
    sessions = SessionService(settings)
    hasher = PasswordHasher()
    mfa = MfaService(box, hasher=hasher)
    return Services(
        settings=settings,
        engine=engine,
        session_factory=create_session_factory(engine),
        redis=redis,
        limiter=limiter,
        queue=queue,
        box=box,
        sessions=sessions,
        mfa=mfa,
        accounts=AccountService(
            settings,
            hasher=hasher,
            sessions=sessions,
            mfa=mfa,
            limiter=limiter,
            box=box,
        ),
        organizations=OrganizationService(),
        memberships=MembershipService(),
        invitations=InvitationService(settings, limiter=limiter, box=box),
        projects=ProjectService(),
    )
