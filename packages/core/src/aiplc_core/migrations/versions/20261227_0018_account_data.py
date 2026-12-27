"""Account policy records and pending deletions."""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"


def upgrade() -> None:
    op.add_column("users", sa.Column("deletion_due", sa.DateTime(timezone=True)))
    op.add_column("users", sa.Column("cancellation_hash", sa.LargeBinary()))
    op.create_index("ix_users_deletion_due", "users", ["deletion_due"])
    op.create_unique_constraint("uq_users_cancellation_hash", "users", ["cancellation_hash"])
    op.create_table(
        "terms_acceptances",
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("terms_version", sa.String(32), primary_key=True),
        sa.Column("privacy_version", sa.String(32), primary_key=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("terms_acceptances")
    op.drop_column("users", "cancellation_hash")
    op.drop_column("users", "deletion_due")
