"""Quotas (ADR-0018, docs/specs/runs.md section 5): which limit applies, and atomic counting."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import date

import pytest
from sqlalchemy.engine import Engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.db.engine import create_engine, create_session_factory
from aiplc_core.modules.usage import LimitScope, UsageKey, UsageService

DAY = date(2026, 12, 18)
DAILY = UsageKey.RUNS_DAILY


@pytest.fixture
async def factory(db: Engine, database_url: str) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_engine(Settings(_env_file=None), url=database_url)  # type: ignore[call-arg]
    yield create_session_factory(engine)
    await engine.dispose()


SERVICE = UsageService({UsageKey.RUNS_CONCURRENT: 1, UsageKey.RUNS_DAILY: 3})


async def test_the_user_override_beats_the_organisation_and_the_default(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    user, org = uuid.uuid4(), uuid.uuid4()
    async with factory() as db:
        assert await SERVICE.limit_for(db, DAILY, user_id=user, organization_id=org) == 3
        await SERVICE.set_limit(
            db, DAILY, scope=LimitScope.ORGANIZATION, subject_id=org, value=10, reason="pilot"
        )
        assert await SERVICE.limit_for(db, DAILY, user_id=user, organization_id=org) == 10
        await SERVICE.set_limit(
            db, DAILY, scope=LimitScope.USER, subject_id=user, value=0, reason="paused"
        )
        assert await SERVICE.limit_for(db, DAILY, user_id=user, organization_id=org) == 0
        # Setting again replaces the override.
        await SERVICE.set_limit(
            db, DAILY, scope=LimitScope.USER, subject_id=user, value=7, reason="resumed"
        )
        assert await SERVICE.limit_for(db, DAILY, user_id=user, organization_id=org) == 7
        with pytest.raises(ValueError):
            await SERVICE.set_limit(
                db, DAILY, scope=LimitScope.USER, subject_id=user, value=-1, reason="no"
            )


async def test_consume_counts_up_to_the_limit_and_not_past_it(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    user = uuid.uuid4()
    async with factory() as db:
        results = [
            await SERVICE.consume(db, DAILY, subject_id=user, limit=2, day=DAY) for _ in range(3)
        ]
        await db.commit()
    assert [(r.ok, r.used) for r in results] == [(True, 1), (True, 2), (False, 2)]
    async with factory() as db:
        assert await SERVICE.used(db, DAILY, subject_id=user, day=DAY) == 2
        assert not (await SERVICE.consume(db, DAILY, subject_id=user, limit=0, day=DAY)).ok


async def test_concurrent_consumers_cannot_both_take_the_last_unit(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    user = uuid.uuid4()

    async def take() -> bool:
        async with factory() as db:
            consumed = await SERVICE.consume(db, DAILY, subject_id=user, limit=3, day=DAY)
            await db.commit()
            return consumed.ok

    taken = await asyncio.gather(*(take() for _ in range(8)))
    assert sum(taken) == 3
    async with factory() as db:
        assert await SERVICE.used(db, DAILY, subject_id=user, day=DAY) == 3
