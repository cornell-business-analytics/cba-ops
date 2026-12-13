"""Alumni database (+ job history)

Revision ID: 0033_alumni
Revises: 0032_members_abroad
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0033_alumni"
down_revision = "0032_members_abroad"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "alumni",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, unique=True),
        sa.Column("membership_id", UUID(as_uuid=True), sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("cornell_email", sa.String(255), nullable=False),
        sa.Column("grad_year", sa.String(20), nullable=True),
        sa.Column("last_role_title", sa.String(100), nullable=True),
        sa.Column("major", sa.String(200), nullable=True),
        sa.Column("headshot_url", sa.String(500), nullable=True),
        sa.Column("graduated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("personal_email", sa.String(320), nullable=True),
        sa.Column("current_company", sa.String(200), nullable=True),
        sa.Column("current_title", sa.String(200), nullable=True),
        sa.Column("location", sa.String(200), nullable=True),
        sa.Column("linkedin_url", sa.String(500), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("work_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("linkedin_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("invite_token_hash", sa.String(64), nullable=True, unique=True),
        sa.Column("invite_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("invite_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("invite_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "alumni_jobs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("alumnus_id", UUID(as_uuid=True), sa.ForeignKey("alumni.id", ondelete="CASCADE"), nullable=False),
        sa.Column("company", sa.String(200), nullable=True),
        sa.Column("title", sa.String(200), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_alumni_jobs_alumnus_id", "alumni_jobs", ["alumnus_id"])


def downgrade() -> None:
    op.drop_index("ix_alumni_jobs_alumnus_id", table_name="alumni_jobs")
    op.drop_table("alumni_jobs")
    op.drop_table("alumni")
