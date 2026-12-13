"""Coffee chat evaluations written in the ops tool

Revision ID: 0035_coffee_chat_scoring
Revises: 0034_alumni_email_optional
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0035_coffee_chat_scoring"
down_revision = "0034_alumni_email_optional"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "coffee_chat_evaluations",
        sa.Column("source", sa.String(10), server_default="form", nullable=False),
    )
    op.add_column(
        "coffee_chat_evaluations",
        sa.Column(
            "applicant_id", UUID(as_uuid=True),
            sa.ForeignKey("coffee_chat_applicants.id", ondelete="SET NULL"), nullable=True,
        ),
    )
    op.add_column(
        "coffee_chat_evaluations",
        sa.Column(
            "evaluator_membership_id", UUID(as_uuid=True),
            sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True,
        ),
    )
    op.create_index("ix_coffee_chat_evaluations_applicant_id", "coffee_chat_evaluations", ["applicant_id"])
    op.create_index(
        "ix_coffee_chat_evaluations_evaluator_membership_id", "coffee_chat_evaluations", ["evaluator_membership_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_coffee_chat_evaluations_evaluator_membership_id", table_name="coffee_chat_evaluations")
    op.drop_index("ix_coffee_chat_evaluations_applicant_id", table_name="coffee_chat_evaluations")
    op.drop_column("coffee_chat_evaluations", "evaluator_membership_id")
    op.drop_column("coffee_chat_evaluations", "applicant_id")
    op.drop_column("coffee_chat_evaluations", "source")
