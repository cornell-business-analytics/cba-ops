"""Coffee chats: outcome (didn't happen / cleared by eboard)

Revision ID: 0037_coffee_chat_outcome
Revises: 0036_alumni_industry
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa

revision = "0037_coffee_chat_outcome"
down_revision = "0036_alumni_industry"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("coffee_chat_applicants", sa.Column("chat_outcome", sa.String(20), nullable=True))


def downgrade() -> None:
    op.drop_column("coffee_chat_applicants", "chat_outcome")
