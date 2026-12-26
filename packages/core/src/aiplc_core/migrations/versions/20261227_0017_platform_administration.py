"""platform administration

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-27 00:21:45.154063
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "beta_invitations",
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("token_hash", sa.LargeBinary(length=32), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_beta_invitations")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_beta_invitations_token_hash")),
    )
    op.create_index(op.f("ix_beta_invitations_email"), "beta_invitations", ["email"], unique=False)
    op.create_table(
        "registration_mode",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.CheckConstraint(
            "mode IN ('open','invitation','closed')", name=op.f("ck_registration_mode_mode")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_registration_mode")),
    )
    op.create_table(
        "run_intake",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("paused", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_run_intake")),
    )
    op.create_table(
        "mfa_reset_requests",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.LargeBinary(length=32), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("complete_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_mfa_reset_requests_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_mfa_reset_requests")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_mfa_reset_requests_token_hash")),
    )
    op.create_index(
        op.f("ix_mfa_reset_requests_complete_at"),
        "mfa_reset_requests",
        ["complete_at"],
        unique=False,
    )
    op.create_table(
        "platform_staff",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("granted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("granted_by", sa.String(length=256), nullable=False),
        sa.CheckConstraint(
            "role IN ('support','administrator')", name=op.f("ck_platform_staff_role")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_platform_staff_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_platform_staff")),
    )
    op.add_column(
        "organizations", sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "organizations", sa.Column("suspension_reason", sa.String(length=200), nullable=True)
    )
    op.add_column("users", sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("suspension_reason", sa.String(length=200), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "suspension_reason")
    op.drop_column("users", "suspended_at")
    op.drop_column("organizations", "suspension_reason")
    op.drop_column("organizations", "suspended_at")
    op.drop_table("platform_staff")
    op.drop_index(op.f("ix_mfa_reset_requests_complete_at"), table_name="mfa_reset_requests")
    op.drop_table("mfa_reset_requests")
    op.drop_table("run_intake")
    op.drop_table("registration_mode")
    op.drop_index(op.f("ix_beta_invitations_email"), table_name="beta_invitations")
    op.drop_table("beta_invitations")
