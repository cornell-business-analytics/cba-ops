import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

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
    cornell_email: Mapped[str] = mapped_column(String(255), nullable=False)
    grad_year: Mapped[str | None] = mapped_column(String(20), nullable=True)
    last_role_title: Mapped[str | None] = mapped_column(String(100), nullable=True)
    major: Mapped[str | None] = mapped_column(String(200), nullable=True)
    headshot_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    graduated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    # How to reach them now (filled in by them, or by eboard)
    personal_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    current_company: Mapped[str | None] = mapped_column(String(200), nullable=True)
    current_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    location: Mapped[str | None] = mapped_column(String(200), nullable=True)
    linkedin_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Stay-in-touch email. Only a hash of the link token is stored.
    invite_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    invite_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invite_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invite_error: Mapped[str | None] = mapped_column(Text, nullable=True)
