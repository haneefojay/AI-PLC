# ruff: noqa: E501
"""targets and deployments (deploy-protocol.md, ADR-0021)

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-23 23:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Only a run that passed, with exactly its program, can be asked for. No later code can skip it.
NEW_DEPLOYMENT = """
CREATE FUNCTION deployments_check_new() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status <> 'requested' OR NEW.on_runtime THEN
        RAISE EXCEPTION 'a deployment starts as a request';
    END IF;
    PERFORM 1 FROM runs r
        JOIN program_versions p ON p.id = r.program_id
        JOIN target_versions v ON v.id = NEW.target_version_id
        JOIN targets t ON t.id = v.target_id
        WHERE r.id = NEW.run_id AND r.status = 'passed'
          AND p.id = NEW.program_id AND p.sha256 = NEW.program_sha256
          AND r.program_sha256 = NEW.program_sha256 AND p.version = NEW.program_version
          AND r.plant_id = v.profile->>'plant'
          AND t.id = NEW.target_id AND t.organization_id = NEW.organization_id
          AND r.organization_id = NEW.organization_id AND r.project_id = NEW.project_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'a deployment needs a run that passed this program for this target';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER deployments_check_new BEFORE INSERT ON deployments
    FOR EACH ROW EXECUTE FUNCTION deployments_check_new();
"""

GUARD = """
CREATE FUNCTION deployments_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    before jsonb := to_jsonb(OLD);
    after jsonb := to_jsonb(NEW);
    people text[] := ARRAY['requested_by_user_id', 'approved_by_user_id', 'stopped_by_user_id'];
    request text[] := ARRAY['id', 'organization_id', 'project_id', 'target_id',
        'target_version_id', 'program_id', 'program_name', 'program_version', 'program_sha256',
        'run_id', 'requested_at', 'expires_at'];
    approval text[] := ARRAY['approved_at', 'same_person', 'replaces_deployment_id'];
    field text;
BEGIN
    -- A deleted user's id may be cleared, whatever the state (ON DELETE SET NULL).
    FOREACH field IN ARRAY people LOOP
        IF before->>field IS NOT NULL AND after->>field IS NOT NULL
           AND before->field IS DISTINCT FROM after->field THEN
            RAISE EXCEPTION 'deployment %: % cannot change', OLD.id, field;
        END IF;
    END LOOP;
    IF OLD.status IN ('failed', 'stopped', 'expired') THEN
        IF (after - people - 'on_runtime') IS DISTINCT FROM (before - people - 'on_runtime')
           OR (NEW.on_runtime AND NOT OLD.on_runtime) THEN
            RAISE EXCEPTION 'deployment % has ended and cannot change', OLD.id;
        END IF;
        RETURN NEW;
    END IF;
    FOREACH field IN ARRAY request LOOP
        IF before->field IS DISTINCT FROM after->field THEN
            RAISE EXCEPTION 'deployment %: % cannot change', OLD.id, field;
        END IF;
    END LOOP;
    IF NOT (OLD.status = 'requested' AND NEW.status = 'approved') THEN
        FOREACH field IN ARRAY approval LOOP
            IF before->field IS DISTINCT FROM after->field THEN
                RAISE EXCEPTION 'deployment %: % cannot change', OLD.id, field;
            END IF;
        END LOOP;
        IF OLD.approved_by_user_id IS NULL AND NEW.approved_by_user_id IS NOT NULL THEN
            RAISE EXCEPTION 'deployment %: the approver cannot change', OLD.id;
        END IF;
    ELSIF NEW.approved_at IS NULL OR NEW.approved_by_user_id IS NULL
          OR NEW.expires_at <= NEW.approved_at THEN
        RAISE EXCEPTION 'deployment % needs an approver, in time', OLD.id;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.status = 'requested' AND NEW.status IN ('approved', 'stopped', 'expired'))
        OR (OLD.status = 'approved' AND NEW.status IN ('deploying', 'stopped'))
        OR (OLD.status = 'deploying' AND NEW.status IN ('running', 'stopped', 'failed'))
        OR (OLD.status = 'running' AND NEW.status = 'stopped')
    ) THEN
        RAISE EXCEPTION 'deployment % cannot move from % to %', OLD.id, OLD.status, NEW.status;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER deployments_guard BEFORE UPDATE ON deployments
    FOR EACH ROW EXECUTE FUNCTION deployments_guard();
CREATE TRIGGER target_versions_immutable BEFORE UPDATE ON target_versions
    FOR EACH ROW EXECUTE FUNCTION aiplc_reject_update();
"""


def upgrade() -> None:
    op.create_table(
        "targets",
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("site_id", sa.String(length=48), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.CheckConstraint("current_version >= 1", name=op.f("ck_targets_version_positive")),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_targets_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_targets")),
        sa.UniqueConstraint("site_id", name=op.f("uq_targets_site_id")),
    )
    op.create_index(
        op.f("ix_targets_organization_id"), "targets", ["organization_id"], unique=False
    )
    op.create_table(
        "target_states",
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("runtime", sa.String(length=16), nullable=False),
        sa.Column("program", sa.String(length=16), nullable=False),
        sa.Column("board", sa.String(length=16), nullable=False),
        sa.Column("runtime_version", sa.String(length=64), nullable=True),
        sa.CheckConstraint(
            "board IN ('ok', 'no_signal', 'unknown')", name=op.f("ck_target_states_board")
        ),
        sa.CheckConstraint(
            "program IN ('deployed', 'cleared', 'other', 'unknown')",
            name=op.f("ck_target_states_program"),
        ),
        sa.CheckConstraint(
            "runtime IN ('running', 'stopped', 'fault', 'unreachable')",
            name=op.f("ck_target_states_runtime"),
        ),
        sa.ForeignKeyConstraint(
            ["target_id"],
            ["targets.id"],
            name=op.f("fk_target_states_target_id_targets"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("target_id", name=op.f("pk_target_states")),
    )
    op.create_table(
        "target_versions",
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("profile", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("profile_sha256", sa.String(length=64), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.CheckConstraint(
            "profile_sha256 ~ '^[0-9a-f]{64}$'", name=op.f("ck_target_versions_sha256_hex")
        ),
        sa.CheckConstraint("version >= 1", name=op.f("ck_target_versions_version_positive")),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_target_versions_created_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["target_id"],
            ["targets.id"],
            name=op.f("fk_target_versions_target_id_targets"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_target_versions")),
        sa.UniqueConstraint(
            "target_id", "version", name=op.f("uq_target_versions_target_id_version")
        ),
    )
    op.create_table(
        "deployments",
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("target_version_id", sa.Uuid(), nullable=False),
        sa.Column("program_id", sa.Uuid(), nullable=False),
        sa.Column("program_name", sa.String(length=128), nullable=False),
        sa.Column("program_version", sa.Integer(), nullable=False),
        sa.Column("program_sha256", sa.String(length=64), nullable=False),
        sa.Column("run_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("failure", sa.String(length=32), nullable=True),
        sa.Column("stop_reason", sa.String(length=16), nullable=True),
        sa.Column("on_runtime", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("requested_by_user_id", sa.Uuid(), nullable=True),
        sa.Column(
            "requested_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("approved_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("same_person", sa.Boolean(), nullable=True),
        sa.Column("replaces_deployment_id", sa.Uuid(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stop_requested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stopped_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.CheckConstraint(
            "(approved_at IS NULL) = (same_person IS NULL) AND (status NOT IN ('approved', 'deploying', 'running', 'failed') OR approved_at IS NOT NULL)",
            name=op.f("ck_deployments_approved"),
        ),
        sa.CheckConstraint(
            "(status = 'failed') = (failure IS NOT NULL) AND COALESCE(failure IN ('approval_outdated', 'runtime_unreachable', 'stop_failed', 'compile_failed', 'program_changed', 'toolchain_changed', 'build_failed', 'start_failed', 'worker_lost', 'internal'), true)",
            name=op.f("ck_deployments_failure"),
        ),
        sa.CheckConstraint(
            "(status = 'stopped') = (stop_reason IS NOT NULL) AND COALESCE(stop_reason IN ('member', 'withdrawn', 'replaced'), true)",
            name=op.f("ck_deployments_stop_reason"),
        ),
        sa.CheckConstraint(
            "status IN ('requested', 'approved', 'deploying', 'running', 'failed', 'stopped', 'expired')",
            name=op.f("ck_deployments_status"),
        ),
        sa.ForeignKeyConstraint(
            ["approved_by_user_id"],
            ["users.id"],
            name=op.f("fk_deployments_approved_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_deployments_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["program_id"],
            ["program_versions.id"],
            name=op.f("fk_deployments_program_id_program_versions"),
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name=op.f("fk_deployments_project_id_projects")
        ),
        sa.ForeignKeyConstraint(
            ["replaces_deployment_id"],
            ["deployments.id"],
            name=op.f("fk_deployments_replaces_deployment_id_deployments"),
        ),
        sa.ForeignKeyConstraint(
            ["requested_by_user_id"],
            ["users.id"],
            name=op.f("fk_deployments_requested_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(["run_id"], ["runs.id"], name=op.f("fk_deployments_run_id_runs")),
        sa.ForeignKeyConstraint(
            ["stopped_by_user_id"],
            ["users.id"],
            name=op.f("fk_deployments_stopped_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["target_id"], ["targets.id"], name=op.f("fk_deployments_target_id_targets")
        ),
        sa.ForeignKeyConstraint(
            ["target_version_id"],
            ["target_versions.id"],
            name=op.f("fk_deployments_target_version_id_target_versions"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_deployments")),
    )
    op.create_index(
        "ix_deployments_org_project",
        "deployments",
        ["organization_id", "project_id", "id"],
        unique=False,
    )
    op.create_index("ix_deployments_target", "deployments", ["target_id", "id"], unique=False)
    op.create_index(
        "uq_deployments_target_on_its_way",
        "deployments",
        ["target_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('approved', 'deploying')"),
    )
    op.create_index(
        "uq_deployments_target_running",
        "deployments",
        ["target_id"],
        unique=True,
        postgresql_where=sa.text("status = 'running'"),
    )
    op.create_table(
        "deployment_approvals",
        sa.Column("deployment_id", sa.Uuid(), nullable=False),
        sa.Column("token_sha256", sa.LargeBinary(length=32), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("replaces_deployment_id", sa.Uuid(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["deployment_id"],
            ["deployments.id"],
            name=op.f("fk_deployment_approvals_deployment_id_deployments"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["replaces_deployment_id"],
            ["deployments.id"],
            name=op.f("fk_deployment_approvals_replaces_deployment_id_deployments"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name=op.f("fk_deployment_approvals_session_id_sessions"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_deployment_approvals_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("deployment_id", name=op.f("pk_deployment_approvals")),
    )
    op.execute(NEW_DEPLOYMENT)
    op.execute(GUARD)


def downgrade() -> None:
    op.drop_table("deployment_approvals")
    op.drop_table("deployments")
    op.drop_table("target_states")
    op.drop_table("target_versions")
    op.drop_table("targets")
    op.execute("DROP FUNCTION deployments_guard()")
    op.execute("DROP FUNCTION deployments_check_new()")
