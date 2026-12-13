"""One pending profile edit request per member

Folds any duplicate pending requests into the newest one (latest value per
field wins), marks the older ones 'superseded', then enforces the rule with a
partial unique index.

Revision ID: 0031_one_pending_edit_request
Revises: 0030_contact_messages
Create Date: 2026-12-12
"""
import json

import sqlalchemy as sa

from alembic import op

revision = "0031_one_pending_edit_request"
down_revision = "0030_contact_messages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "profile_edit_requests",
        sa.Column("submission_count", sa.Integer(), server_default="1", nullable=False),
    )

    conn = op.get_bind()
    rows = conn.execute(
        sa.text(
            "SELECT id, membership_id, changes FROM profile_edit_requests "
            "WHERE status = 'pending' ORDER BY membership_id, created_at"
        )
    ).fetchall()
    by_member: dict = {}
    for row in rows:
        by_member.setdefault(row.membership_id, []).append(row)

    for reqs in by_member.values():
        if len(reqs) < 2:
            continue
        merged: dict = {}
        for r in reqs:  # oldest -> newest, so newer values overwrite
            merged.update(r.changes or {})
        keep, older = reqs[-1], reqs[:-1]
        conn.execute(
            sa.text(
                "UPDATE profile_edit_requests SET changes = CAST(:c AS jsonb), "
                "submission_count = :n WHERE id = :id"
            ),
            {"c": json.dumps(merged), "n": len(reqs), "id": keep.id},
        )
        conn.execute(
            sa.text(
                "UPDATE profile_edit_requests SET status = 'superseded', "
                "reviewer_note = 'Merged into a newer request' WHERE id = ANY(:ids)"
            ),
            {"ids": [r.id for r in older]},
        )

    op.create_index(
        "uq_profile_edit_requests_one_pending",
        "profile_edit_requests",
        ["membership_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("uq_profile_edit_requests_one_pending", table_name="profile_edit_requests")
    op.drop_column("profile_edit_requests", "submission_count")
