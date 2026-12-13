"""Members abroad: is_abroad flag + optional location

Revision ID: 0032_members_abroad
Revises: 0031_one_pending_edit_request
Create Date: 2026-12-12
"""
from alembic import op
import sqlalchemy as sa

revision = "0032_members_abroad"
down_revision = "0031_one_pending_edit_request"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "memberships",
        sa.Column("is_abroad", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column("memberships", sa.Column("abroad_location", sa.String(120), nullable=True))
    # "abroad" used to be a website_role value; it is now its own flag so a
    # member's real position survives a semester away.
    op.execute(
        "UPDATE memberships SET is_abroad = true, website_role = NULL WHERE website_role = 'abroad'"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE memberships SET website_role = 'abroad' WHERE is_abroad AND website_role IS NULL"
    )
    op.drop_column("memberships", "abroad_location")
    op.drop_column("memberships", "is_abroad")
