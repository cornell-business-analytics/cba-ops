import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDMixin


class Alumnus(UUIDMixin, TimestampMixin, Base):
    """A member who graduated. Snapshot of who they were in the club, plus how
    to reach them now (they fill that in from the emailed stay-in-touch link)."""

    __tablename__ = "alumni"

    # The ops-tool account and membership they came from. Kept so a mistaken
    # graduation can be undone; nulled if those rows are ever deleted.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, unique=True
    )
    membership_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True
    )

    # Snapshot at graduation
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Null for people added by CSV import without a Cornell address.
    cornell_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    grad_year: Mapped[str | None] = mapped_column(String(20), nullable=True)
    last_role_title: Mapped[str | None] = mapped_column(String(100), nullable=True)
    major: Mapped[str | None] = mapped_column(String(200), nullable=True)
    headshot_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    graduated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    # How to reach them now (filled in by them, or by eboard)
    personal_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    current_company: Mapped[str | None] = mapped_column(String(200), nullable=True)
    current_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    current_industry: Mapped[str | None] = mapped_column(String(100), nullable=True)
    location: Mapped[str | None] = mapped_column(String(200), nullable=True)
    linkedin_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # When current_company/current_title last changed, and when someone last
    # looked at their LinkedIn to see if it's still right.
    work_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    linkedin_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Stay-in-touch email. Only a hash of the link token is stored.
    invite_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    invite_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invite_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invite_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    past_jobs: Mapped[list["AlumnusJob"]] = relationship(
        back_populates="alumnus", cascade="all, delete-orphan", order_by="AlumnusJob.ended_at.desc()"
    )


class AlumnusJob(UUIDMixin, Base):
    """A job an alumnus used to have. Written automatically when their current
    company or title is changed, so the history builds itself."""

    __tablename__ = "alumni_jobs"

    alumnus_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("alumni.id", ondelete="CASCADE"), nullable=False, index=True
    )
    company: Mapped[str | None] = mapped_column(String(200), nullable=True)
    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Roughly when we first knew about this job, and when we saw it had changed.
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    alumnus: Mapped["Alumnus"] = relationship(back_populates="past_jobs")
