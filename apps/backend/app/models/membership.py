import uuid

from sqlalchemy import Boolean, Float, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDMixin


class Cohort(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "cohorts"

    semester: Mapped[str] = mapped_column(String(20), nullable=False, unique=True)  # e.g. "SP26"

    memberships: Mapped[list["Membership"]] = relationship(back_populates="cohort")


class Membership(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "memberships"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    cohort_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # Public profile fields
    role_title: Mapped[str] = mapped_column(String(100), nullable=False, default="Analyst")
    headshot_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    headshot_focal_x: Mapped[float] = mapped_column(Float, nullable=False, default=50.0)
    headshot_focal_y: Mapped[float] = mapped_column(Float, nullable=False, default=50.0)
    hometown: Mapped[str | None] = mapped_column(String(100), nullable=True)
    major: Mapped[str | None] = mapped_column(String(200), nullable=True)
    grad_year: Mapped[str | None] = mapped_column(String(20), nullable=True)
    campus_involvements: Mapped[str | None] = mapped_column(Text, nullable=True)
    professional_experience: Mapped[str | None] = mapped_column(Text, nullable=True)
    interests: Mapped[str | None] = mapped_column(Text, nullable=True)
    bio: Mapped[str | None] = mapped_column(Text, nullable=True)
    linkedin_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Website display — overrides user.role for grouping on the public team page
    # Values: "eboard" | "director" | "pm" | "analyst" | "hidden" | None (falls back to user.role).
    # Abroad is the separate is_abroad flag below, not a website_role.
    website_role: Mapped[str | None] = mapped_column(String(20), nullable=True)

    professional_is_interests: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # Studying abroad this semester. Set by eboard only (PATCH /members/{id}/abroad).
    is_abroad: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    abroad_location: Mapped[str | None] = mapped_column(String(120), nullable=True)

    # Private fields
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    user: Mapped["User"] = relationship(back_populates="memberships")  # noqa: F821
    cohort: Mapped["Cohort"] = relationship(back_populates="memberships")
    profile_edit_requests: Mapped[list["ProfileEditRequest"]] = relationship(back_populates="membership")


class ProfileEditRequest(UUIDMixin, TimestampMixin, Base):
    """Pending profile edits that require Director/EBoard approval."""
    __tablename__ = "profile_edit_requests"

    membership_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("memberships.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    changes: Mapped[dict] = mapped_column(__import__("sqlalchemy.dialects.postgresql", fromlist=["JSONB"]).JSONB, nullable=False)
    # pending | approved | rejected | superseded (legacy duplicate folded into a newer request)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    reviewer_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # How many member submissions were folded into this request.
    submission_count: Mapped[int] = mapped_column(Integer, default=1, server_default="1", nullable=False)

    # At most one pending request per member (see submit_edit_request).
    __table_args__ = (
        Index(
            "uq_profile_edit_requests_one_pending",
            "membership_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
            sqlite_where=text("status = 'pending'"),  # test DB
        ),
    )

    membership: Mapped["Membership"] = relationship(back_populates="profile_edit_requests")
