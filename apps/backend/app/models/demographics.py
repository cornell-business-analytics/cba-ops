import uuid

from sqlalchemy import Boolean, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class MemberDemographics(TimestampMixin, Base):
    """A member's own, optional diversity answers.

    Kept in its own table, never joined into member/profile responses: only the
    member can read their row, and e-board only ever sees totals
    (app/modules/ops/demographics.py).
    """

    __tablename__ = "member_demographics"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    gender: Mapped[str | None] = mapped_column(String(30), nullable=True)
    race: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    is_international: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
