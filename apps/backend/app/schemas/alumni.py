import re
import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.schemas.member import _proxy_url

# Loose on purpose (one @, no spaces, a dot in the domain): a human reads it.
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _clean(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    return v or None


def _clean_email(v: str | None) -> str | None:
    v = _clean(v)
    if v is None:
        return None
    if not _EMAIL_RE.match(v):
        raise ValueError("must be a valid email address")
    return v.lower()


def _clean_linkedin(v: str | None) -> str | None:
    v = _clean(v)
    if v and not v.startswith(("http://", "https://")):
        v = "https://" + v
    return v


class AlumnusJobPublic(BaseModel):
    company: str | None
    title: str | None
    started_at: datetime | None
    ended_at: datetime

    model_config = {"from_attributes": True}


class AlumnusPublic(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    membership_id: uuid.UUID | None
    name: str
    cornell_email: str | None
    grad_year: str | None
    last_role_title: str | None
    major: str | None
    headshot_url: str | None
    graduated_at: datetime
    personal_email: str | None
    current_company: str | None
    current_title: str | None
    current_industry: str | None
    location: str | None
    linkedin_url: str | None
    notes: str | None
    responded_at: datetime | None
    invite_sent_at: datetime | None
    invite_error: str | None
    work_updated_at: datetime | None
    linkedin_checked_at: datetime | None
    past_jobs: list[AlumnusJobPublic] = []

    model_config = {"from_attributes": True}

    @field_validator("headshot_url", mode="before")
    @classmethod
    def proxy_headshot(cls, v: str | None) -> str | None:
        return _proxy_url(v)


class GraduateRequest(BaseModel):
    membership_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    send_email: bool = True


class PastJob(BaseModel):
    company: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, max_length=200)

    @field_validator("company", "title")
    @classmethod
    def _text(cls, v: str | None) -> str | None:
        return _clean(v)


class AlumnusUpdate(BaseModel):
    """Eboard/director edits. Only the fields sent are changed."""
    personal_email: str | None = Field(default=None, max_length=320)
    current_company: str | None = Field(default=None, max_length=200)
    current_title: str | None = Field(default=None, max_length=200)
    current_industry: str | None = Field(default=None, max_length=100)
    major: str | None = Field(default=None, max_length=200)
    # When sent, replaces their list of past jobs (most recent first).
    past_jobs: list[PastJob] | None = Field(default=None, max_length=30)
    location: str | None = Field(default=None, max_length=200)
    linkedin_url: str | None = Field(default=None, max_length=500)
    grad_year: str | None = Field(default=None, max_length=20)
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("personal_email")
    @classmethod
    def _email(cls, v: str | None) -> str | None:
        return _clean_email(v)

    @field_validator("linkedin_url")
    @classmethod
    def _linkedin(cls, v: str | None) -> str | None:
        return _clean_linkedin(v)

    @field_validator("current_company", "current_title", "current_industry", "major", "location", "grad_year", "notes")
    @classmethod
    def _text(cls, v: str | None) -> str | None:
        return _clean(v)


# ---------------------------------------------------------------------------
# Public stay-in-touch form (website)
# ---------------------------------------------------------------------------

class StayInTouchView(BaseModel):
    first_name: str
    personal_email: str | None
    current_company: str | None
    current_title: str | None
    current_industry: str | None
    location: str | None
    linkedin_url: str | None


class StayInTouchSubmit(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    personal_email: str = Field(min_length=3, max_length=320)
    current_company: str | None = Field(default=None, max_length=200)
    current_title: str | None = Field(default=None, max_length=200)
    current_industry: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=200)
    linkedin_url: str | None = Field(default=None, max_length=500)

    @field_validator("personal_email")
    @classmethod
    def _personal(cls, v: str) -> str:
        v = _clean_email(v)
        if v is None:
            raise ValueError("must be a valid email address")
        if v.endswith("cornell.edu"):
            raise ValueError("please use a personal (non-Cornell) address")
        return v

    @field_validator("linkedin_url")
    @classmethod
    def _linkedin(cls, v: str | None) -> str | None:
        return _clean_linkedin(v)

    @field_validator("current_company", "current_title", "current_industry", "location")
    @classmethod
    def _text(cls, v: str | None) -> str | None:
        return _clean(v)


# ---------------------------------------------------------------------------
# CSV import (read by Claude, reviewed by eboard, then saved)
# ---------------------------------------------------------------------------

class AlumnusImportRow(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    cornell_email: str | None = Field(default=None, max_length=255)
    personal_email: str | None = Field(default=None, max_length=320)
    grad_year: str | None = Field(default=None, max_length=20)
    last_role_title: str | None = Field(default=None, max_length=100)
    major: str | None = Field(default=None, max_length=200)
    current_company: str | None = Field(default=None, max_length=200)
    current_title: str | None = Field(default=None, max_length=200)
    current_industry: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=200)
    linkedin_url: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=5000)
    past_jobs: list[PastJob] = Field(default_factory=list, max_length=30)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("name is required")
        return v

    @field_validator("cornell_email", "personal_email")
    @classmethod
    def _emails(cls, v: str | None) -> str | None:
        return _clean_email(v)

    @field_validator("linkedin_url")
    @classmethod
    def _linkedin(cls, v: str | None) -> str | None:
        return _clean_linkedin(v)

    @field_validator("grad_year", "last_role_title", "major", "current_company", "current_title", "current_industry", "location", "notes")
    @classmethod
    def _text(cls, v: str | None) -> str | None:
        return _clean(v)


class ImportPreviewRequest(BaseModel):
    csv_text: str = Field(min_length=1, max_length=400_000)


class ImportPreviewRow(AlumnusImportRow):
    # Existing alumnus this row seems to match, if any (same email, or same name + class).
    duplicate_of: uuid.UUID | None = None
    duplicate_name: str | None = None


class ImportPreview(BaseModel):
    rows: list[ImportPreviewRow]
    warnings: list[str]


class ImportRequest(BaseModel):
    rows: list[AlumnusImportRow] = Field(min_length=1, max_length=2000)
