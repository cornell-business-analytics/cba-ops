"""Members' own optional diversity answers (private; aggregate-only for e-board)

Revision ID: 0039_member_demographics
Revises: 0038_missing_indexes
"""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

from alembic import op

revision = "0039_member_demographics"
down_revision = "0038_missing_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "member_demographics",
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("gender", sa.String(30), nullable=True),
        sa.Column("race", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("is_international", sa.Boolean, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("member_demographics")
