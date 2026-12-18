"""Alembic migrations: upgrade, downgrade and upgrade again on a scratch database; no drift."""

from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.exc import DBAPIError

from aiplc_core.kernel.db.base import Base

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


def config_for(url: str) -> Config:
    config = Config(str(ALEMBIC_INI))
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    config.attributes["configure_logger"] = False
    return config


def tables(url: str) -> set[str]:
    engine = sa.create_engine(url)
    try:
        return set(sa.inspect(engine).get_table_names())
    finally:
        engine.dispose()


def test_upgrade_downgrade_upgrade_and_no_drift(empty_database_url: str) -> None:
    config = config_for(empty_database_url)
    expected = {table.name for table in Base.metadata.sorted_tables}

    command.upgrade(config, "head")
    assert tables(empty_database_url) == expected | {"alembic_version"}

    command.downgrade(config, "base")
    assert tables(empty_database_url) == {"alembic_version"}
    engine = sa.create_engine(empty_database_url)
    with engine.connect() as connection:
        functions = connection.scalars(
            sa.text("SELECT proname FROM pg_proc WHERE proname = 'audit_events_append_only'")
        ).all()
    engine.dispose()
    assert functions == []

    command.upgrade(config, "head")
    command.check(config)  # the models and the migrations agree


def test_audit_events_are_append_only(empty_database_url: str) -> None:
    command.upgrade(config_for(empty_database_url), "head")
    engine = sa.create_engine(empty_database_url)
    try:
        with engine.begin() as connection:
            connection.execute(
                sa.text(
                    "INSERT INTO audit_events (id, event_type, metadata) "
                    "VALUES (gen_random_uuid(), 'auth.registered', '{}')"
                )
            )
        for statement in ("UPDATE audit_events SET event_type = 'x'", "DELETE FROM audit_events"):
            with pytest.raises(DBAPIError, match="append-only"), engine.begin() as c:
                c.execute(sa.text(statement))
    finally:
        engine.dispose()
