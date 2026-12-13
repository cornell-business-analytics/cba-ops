"""Alumni: current industry

Revision ID: 0036_alumni_industry
Revises: 0035_coffee_chat_scoring
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa

revision = "0036_alumni_industry"
down_revision = "0035_coffee_chat_scoring"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("alumni", sa.Column("current_industry", sa.String(100), nullable=True))


def downgrade() -> None:
    op.drop_column("alumni", "current_industry")
