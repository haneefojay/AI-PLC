"""Immutable confirmed compositions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0015"
down_revision = "0014"


def upgrade() -> None:
    op.create_table(
        "project_plants",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "project_id",
            sa.Uuid(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "spec_version_id",
            sa.Uuid(),
            sa.ForeignKey("io_specs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("document", postgresql.JSONB()),
        sa.UniqueConstraint("project_id", "revision"),
    )
    op.execute("""
    CREATE FUNCTION protect_confirmed_plant() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF OLD.status='confirmed' THEN
            RAISE EXCEPTION 'Confirmed plants are immutable';
        END IF;
        RETURN NEW;
    END $$""")
    op.execute("""CREATE TRIGGER project_plants_immutable BEFORE UPDATE ON project_plants
        FOR EACH ROW EXECUTE FUNCTION protect_confirmed_plant()""")


def downgrade() -> None:
    op.drop_table("project_plants")
    op.execute("DROP FUNCTION protect_confirmed_plant()")
