"""program versions say whether the scripted model wrote them (runs.md section 10b)

A version can outlive the run that wrote it, so it stores its own value. Existing agent versions
take theirs from the settings pinned on their run or benchmark run; one from before the settings
were pinned stays null. Program versions never change, so the trigger that enforces it is lifted
for this backfill only, inside the migration's transaction.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-23 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BACKFILL = """
UPDATE program_versions AS program SET scripted = found.scripted
FROM (
    SELECT round.program_id AS id, run.agent_config->>'provider' = 'fixture' AS scripted
    FROM run_rounds AS round JOIN runs AS run ON run.id = round.run_id
    UNION
    SELECT (result.baseline->>'program_id')::uuid, bench.pins->>'provider' = 'fixture'
    FROM benchmark_results AS result JOIN benchmark_runs AS bench
        ON bench.id = result.benchmark_id
    WHERE result.baseline->>'program_id' IS NOT NULL
) AS found
WHERE program.id = found.id AND program.origin = 'agent' AND found.scripted IS NOT NULL
"""


def upgrade() -> None:
    op.add_column("program_versions", sa.Column("scripted", sa.Boolean(), nullable=True))
    op.execute("ALTER TABLE program_versions DISABLE TRIGGER program_versions_immutable")
    op.execute("UPDATE program_versions SET scripted = false WHERE origin = 'manual'")
    op.execute(BACKFILL)
    op.execute("ALTER TABLE program_versions ENABLE TRIGGER program_versions_immutable")
    op.create_check_constraint(
        op.f("ck_program_versions_scripted"),
        "program_versions",
        "origin = 'agent' OR scripted IS FALSE",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_program_versions_scripted"), "program_versions", type_="check")
    op.drop_column("program_versions", "scripted")
