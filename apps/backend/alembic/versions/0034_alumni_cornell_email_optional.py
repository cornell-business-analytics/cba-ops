"""Alumni: Cornell email optional (people added by CSV import may not have one)

Revision ID: 0034_alumni_cornell_email_optional
Revises: 0033_alumni
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa

revision = "0034_alumni_cornell_email_optional"
down_revision = "0033_alumni"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("alumni", "cornell_email", existing_type=sa.String(255), nullable=True)


def downgrade() -> None:
    op.execute("UPDATE alumni SET cornell_email = '' WHERE cornell_email IS NULL")
    op.alter_column("alumni", "cornell_email", existing_type=sa.String(255), nullable=False)
