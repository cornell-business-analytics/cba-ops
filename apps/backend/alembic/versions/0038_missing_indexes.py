"""Create indexes the models declare but no migration ever made.

Revision ID: 0038_missing_indexes
Revises: 0037_coffee_chat_outcome
"""
from alembic import op

revision = "0038_missing_indexes"
down_revision = "0037_coffee_chat_outcome"
branch_labels = None
depends_on = None

_INDEXES = [
    ("ix_coffee_chats_member_id", "coffee_chats", "member_id"),
    ("ix_interview_scores_member_id", "interview_scores", "member_id"),
    ("ix_pages_status", "pages", "status"),
]


def upgrade() -> None:
    for name, table, column in _INDEXES:
        op.execute(f"CREATE INDEX IF NOT EXISTS {name} ON {table} ({column})")


def downgrade() -> None:
    for name, _, _ in _INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {name}")
