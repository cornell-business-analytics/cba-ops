import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDMixin

_DEFAULT_COLUMN_MAPPING = {
    "name_col": "Full Name",
    "email_col": "Cornell Email Address",
    "grad_col": "Graduation Date",
    "major_col": "Intended Major(s)",
    "request_col": "Paired Member",
    "timestamp_col": "Timestamp",
}


class RecruitmentCycle(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "recruitment_cycles"

    name: Mapped[str] = mapped_column(String(100), nullable=False)
    sheet_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Editable email template fields
    pairing_subject: Mapped[str] = mapped_column(
        String(200), nullable=False,
        default="[Response Requested] CBA Coffee Chat Pairing"
    )
    pairing_body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    rejection_subject: Mapped[str] = mapped_column(
        String(200), nullable=False,
        default="[Update] CBA Coffee Chat Request"
    )
    rejection_body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sender_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    sender_title: Mapped[str] = mapped_column(String(100), nullable=False, default="Director of Recruitment")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    column_mapping: Mapped[dict] = mapped_column(JSONB, nullable=False, default=_DEFAULT_COLUMN_MAPPING, server_default="{}")
    evaluation_sheet_id: Mapped[str | None] = mapped_column(String(500), nullable=True)

    applicants: Mapped[list["CoffeeChatApplicant"]] = relationship(back_populates="cycle", cascade="all, delete-orphan")
    evaluations: Mapped[list["CoffeeChatEvaluation"]] = relationship(back_populates="cycle", cascade="all, delete-orphan")
    participants: Mapped[list["CycleParticipant"]] = relationship(back_populates="cycle", cascade="all, delete-orphan")


class CoffeeChatApplicant(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "coffee_chat_applicants"

    cycle_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recruitment_cycles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(200), nullable=False)
    netid: Mapped[str] = mapped_column(String(50), nullable=False)
    grad_date: Mapped[str | None] = mapped_column(String(50), nullable=True)
    major: Mapped[str | None] = mapped_column(String(200), nullable=True)
    fields_of_interest: Mapped[str | None] = mapped_column(Text, nullable=True)
    requested_member_raw: Mapped[str | None] = mapped_column(String(200), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    row_key: Mapped[str | None] = mapped_column(String(200), nullable=True)  # timestamp or row index — dedup key

    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")

    # Pairing
    paired_membership_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True, index=True
    )
    pairing_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="unpaired"
    )  # unpaired | paired | sent | rejected | needs_attention
    gmail_message_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Why an assigned chat won't be scored. None: waiting on (or has) a score.
    # "no_chat": the paired member said the chat never happened.
    # "cleared": eboard cleared it from everyone's to-score list.
    chat_outcome: Mapped[str | None] = mapped_column(String(20), nullable=True)

    cycle: Mapped["RecruitmentCycle"] = relationship(back_populates="applicants")
    paired_membership: Mapped["Membership | None"] = relationship()  # noqa: F821


class CoffeeChatEvaluation(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "coffee_chat_evaluations"

    cycle_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recruitment_cycles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    row_key: Mapped[str] = mapped_column(String(300), nullable=False)
    applicant_name: Mapped[str] = mapped_column(String(200), nullable=False)
    applicant_email: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    member_name: Mapped[str] = mapped_column(String(200), nullable=False)
    chat_date: Mapped[str | None] = mapped_column(String(100), nullable=True)
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)

    # "form": imported from the Google Form sheet. "ops": written by the paired
    # member in the ops tool (My Coffee Chats), linked to the applicant and member.
    source: Mapped[str] = mapped_column(String(10), nullable=False, default="form", server_default="form")
    applicant_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("coffee_chat_applicants.id", ondelete="SET NULL"), nullable=True, index=True
    )
    evaluator_membership_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True, index=True
    )

    cycle: Mapped["RecruitmentCycle"] = relationship(back_populates="evaluations")


class CycleParticipant(UUIDMixin, TimestampMixin, Base):
    """Stores members opted OUT of auto-pairing for a cycle. All active members are eligible by default."""
    __tablename__ = "cycle_participants"
    __table_args__ = (UniqueConstraint("cycle_id", "membership_id", name="uq_cycle_participant"),)

    cycle_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recruitment_cycles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    membership_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("memberships.id", ondelete="CASCADE"), nullable=False, index=True
    )

    cycle: Mapped["RecruitmentCycle"] = relationship(back_populates="participants")
    membership: Mapped["Membership"] = relationship()  # noqa: F821


class GmailToken(UUIDMixin, TimestampMixin, Base):
    """One row per user — each user connects their own Gmail account."""
    __tablename__ = "gmail_tokens"

    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True, unique=True
    )
    access_token: Mapped[str] = mapped_column(Text, nullable=False)
    refresh_token: Mapped[str] = mapped_column(Text, nullable=False)
    token_expiry: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    account_email: Mapped[str | None] = mapped_column(String(200), nullable=True)
