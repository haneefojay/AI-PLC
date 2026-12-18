"""Fixtures shared by every package's tests: a migrated Postgres test database and a Redis db.

Tests that ask for ``database_url``/``db`` or ``redis_url`` need the services running
(``make services``; CI runs them as service containers). They fail with a clear message when
the services are unreachable rather than skipping, so a broken setup is never mistaken for a
pass.

- ``AIPLC_TEST_DATABASE_URL`` (default: ``AIPLC_DATABASE_URL`` from ``.env`` with the database
  renamed to ``aiplc_test``). The database is created if missing and migrated once per run;
  every test that uses ``db`` starts from empty tables.
- ``AIPLC_TEST_REDIS_URL`` (default ``redis://localhost:6379/15``), flushed around each test.
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import pytest
import redis
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import OperationalError

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.db.base import Base

ALEMBIC_INI = Path(__file__).parent / "packages" / "core" / "alembic.ini"
TEST_DATABASE = "aiplc_test"


def _test_database_url() -> str:
    explicit = os.environ.get("AIPLC_TEST_DATABASE_URL", "").strip()
    if explicit:
        return explicit
    url = make_url(Settings().database_url).set(database=TEST_DATABASE)
    return url.render_as_string(hide_password=False)


def _ensure_database(url: str) -> None:
    parsed = make_url(url)
    admin = sa.create_engine(parsed.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as connection:
            exists = connection.scalar(
                sa.text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": parsed.database},
            )
            if not exists:
                connection.execute(sa.text(f'CREATE DATABASE "{parsed.database}"'))
    except OperationalError as exc:
        pytest.fail(
            f"Postgres is not reachable for the tests ({parsed.render_as_string()}): start it "
            f"with `make services`, or set AIPLC_TEST_DATABASE_URL.\n{exc}",
            pytrace=False,
        )
    finally:
        admin.dispose()


@pytest.fixture
def empty_database_url() -> Iterator[str]:
    """A freshly created, empty database next to the test database (for migration tests)."""
    url = make_url(_test_database_url())
    scratch = url.set(database=f"{url.database}_scratch")
    _ensure_database(_test_database_url())
    admin = sa.create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        connection.execute(sa.text(f'DROP DATABASE IF EXISTS "{scratch.database}" WITH (FORCE)'))
        connection.execute(sa.text(f'CREATE DATABASE "{scratch.database}"'))
    yield scratch.render_as_string(hide_password=False)
    with admin.connect() as connection:
        connection.execute(sa.text(f'DROP DATABASE IF EXISTS "{scratch.database}" WITH (FORCE)'))
    admin.dispose()


def alembic_config(url: str) -> Config:
    config = Config(str(ALEMBIC_INI))
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    config.attributes["configure_logger"] = False
    return config


@pytest.fixture(scope="session")
def database_url() -> str:
    """The migrated test database (created and upgraded to head once per run)."""
    url = _test_database_url()
    _ensure_database(url)
    command.upgrade(alembic_config(url), "head")
    return url


@pytest.fixture
def db(database_url: str) -> Iterator[Engine]:
    """A synchronous engine on the test database, with every table emptied first."""
    engine = sa.create_engine(database_url)
    tables = ", ".join(f'"{table.name}"' for table in Base.metadata.sorted_tables)
    with engine.begin() as connection:
        connection.execute(sa.text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    yield engine
    engine.dispose()


@pytest.fixture
def redis_url() -> Iterator[str]:
    """A Redis database for this test, flushed before and after."""
    url = os.environ.get("AIPLC_TEST_REDIS_URL", "").strip() or "redis://localhost:6379/15"
    client = redis.Redis.from_url(url)  # pyright: ignore[reportUnknownMemberType]
    try:
        client.flushdb()  # pyright: ignore[reportUnknownMemberType]
    except redis.ConnectionError as exc:
        pytest.fail(
            f"Redis is not reachable for the tests ({url}): start it with `make services`, or "
            f"set AIPLC_TEST_REDIS_URL.\n{exc}",
            pytrace=False,
        )
    yield url
    client.flushdb()  # pyright: ignore[reportUnknownMemberType]
    client.close()
