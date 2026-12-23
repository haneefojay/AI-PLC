"""Alembic migrations: upgrade, downgrade and upgrade again on a scratch database; no drift."""

import uuid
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
    command.upgrade(config, "head")
    # Read after the migration environment has imported every model.
    expected = {table.name for table in Base.metadata.sorted_tables}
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


def _insert(connection: sa.Connection, table: str, **values: object) -> None:
    """A row with only what the test is about: every other required column gets a filler."""
    fillers = {"UUID": uuid.uuid4, "INTEGER": lambda: 1, "BIGINT": lambda: 1, "JSONB": lambda: "{}"}
    for column in sa.inspect(connection).get_columns(table):
        name, kind = column["name"], str(column["type"])
        if name not in values and not column["nullable"] and column["default"] is None:
            values[name] = fillers.get(kind, lambda: "x")()
    names = list(values)
    marks = ", ".join(f":{name}" for name in names)
    connection.execute(
        sa.text(f"INSERT INTO {table} ({', '.join(names)}) VALUES ({marks})"),  # noqa: S608
        values,
    )


def test_scripted_programs_are_marked_from_what_wrote_them(empty_database_url: str) -> None:
    """0010: a scripted, a real and an unrecorded run, a scripted baseline and a manual program."""
    config = config_for(empty_database_url)
    command.upgrade(config, "0009")
    engine = sa.create_engine(empty_database_url)
    programs = {
        name: uuid.uuid4() for name in ("scripted", "real", "unrecorded", "baseline", "manual")
    }
    pins = {"scripted": '{"provider": "fixture"}', "real": '{"provider": "openai"}'}
    try:
        with engine.begin() as c:
            # Only the rows this is about: no foreign keys or triggers while they are written.
            c.execute(sa.text("SET LOCAL session_replication_role = replica"))
            for number, (name, program) in enumerate(programs.items(), 1):
                _insert(
                    c,
                    "program_versions",
                    id=program,
                    version=number,
                    origin="manual" if name == "manual" else "agent",
                    sha256="0" * 64,
                )
                if name in {"baseline", "manual"}:
                    continue
                run = uuid.uuid4()
                _insert(
                    c,
                    "runs",
                    id=run,
                    mode="agent",
                    status="queued",
                    spec_version_id=uuid.uuid4(),
                    verification_level="reference_plant",
                    agent_config=pins.get(name),
                    time_limit_seconds=60,
                )
                _insert(c, "run_rounds", run_id=run, program_id=program)
            bench = uuid.uuid4()
            _insert(c, "benchmark_runs", id=bench, status="running", pins=pins["scripted"])
            baseline = f'{{"program_id": "{programs["baseline"]}"}}'
            _insert(c, "benchmark_results", benchmark_id=bench, status="open", baseline=baseline)

        command.upgrade(config, "head")
        command.downgrade(config, "0009")
        command.upgrade(config, "head")

        with engine.connect() as c:
            found = dict(c.execute(sa.text("SELECT id, scripted FROM program_versions")).all())
        assert {name: found[program] for name, program in programs.items()} == {
            "scripted": True,
            "real": False,
            "unrecorded": None,
            "baseline": True,
            "manual": False,
        }
        with pytest.raises(DBAPIError, match="program_versions"), engine.begin() as c:
            c.execute(sa.text("UPDATE program_versions SET scripted = true"))
    finally:
        engine.dispose()


@pytest.mark.parametrize(
    ("limit", "paused", "kept"), [(0, False, False), (0, True, True), (5_000_000, False, True)]
)
def test_only_a_ceiling_of_zero_is_forgotten(
    empty_database_url: str, limit: int, paused: bool, kept: bool
) -> None:
    """0011: a zero left by a free scripted call; never a pause or a limit someone chose."""
    config = config_for(empty_database_url)
    command.upgrade(config, "0010")
    engine = sa.create_engine(empty_database_url)
    try:
        with engine.begin() as c:
            _insert(c, "usage_budget", id=1, limit_usd_micros=limit, paused=paused)
        command.upgrade(config, "head")
        with engine.connect() as c:
            assert c.scalar(sa.text("SELECT count(*) FROM usage_budget")) == int(kept)
    finally:
        engine.dispose()
