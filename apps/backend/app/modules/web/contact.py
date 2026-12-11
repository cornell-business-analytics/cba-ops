"""Public website contact form: store the message, then email it to the club inbox."""
import base64
import re
from datetime import datetime, timezone
from email.message import EmailMessage

import httpx
import structlog
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.middleware import limiter
from app.db.session import get_db
from app.models.contact import ContactMessage
from app.modules.ops.recruitment import SHARED_SENDER, get_shared_gmail_token

logger = structlog.get_logger()

router = APIRouter(tags=["web"])

# Deliberately loose: one @, no spaces, a dot in the domain. The reply goes to a human.
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ContactCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: str = Field(min_length=3, max_length=320)
    message: str = Field(min_length=1, max_length=5000)
    # Honeypot: hidden from people by the form, filled in by naive bots.
    website: str | None = Field(default=None, max_length=500)

    @field_validator("name", "message")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be blank")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip()
        if not _EMAIL_RE.match(v):
            raise ValueError("must be a valid email address")
        return v


class ContactAccepted(BaseModel):
    ok: bool = True


def _build_raw_email(msg: ContactMessage) -> str:
    # Header values: drop CR/LF so a crafted name/email can't inject extra headers.
    def header_safe(s: str) -> str:
        return " ".join(s.splitlines()).strip()

    email = EmailMessage()
    email["To"] = SHARED_SENDER
    email["From"] = SHARED_SENDER
    email["Reply-To"] = header_safe(msg.email)
    email["Subject"] = f"[Website contact] {header_safe(msg.name)[:120]}"
    # Plain text only, so visitor input can never render as HTML in the inbox.
    email.set_content(
        f"New message from the cornellbusinessanalytics.org contact form.\n\n"
        f"Name: {msg.name}\nEmail: {msg.email}\n\n{msg.message}\n\n"
        f"— Reply to this email to respond directly to the sender."
    )
    return base64.urlsafe_b64encode(email.as_bytes()).decode()


async def _email_club_inbox(db: AsyncSession, msg: ContactMessage) -> None:
    """Best effort: record the outcome on the row; never fail the visitor's request."""
    try:
        token = await get_shared_gmail_token(db)
        if token is None:
            msg.email_error = f"{SHARED_SENDER} Gmail is not connected in the ops tool"
            return
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                headers={"Authorization": f"Bearer {token.access_token}"},
                json={"raw": _build_raw_email(msg)},
            )
        if resp.status_code in (200, 201):
            msg.emailed_at = datetime.now(timezone.utc)
            msg.email_error = None
        else:
            msg.email_error = f"Gmail send failed: HTTP {resp.status_code} {resp.text[:300]}"
    except Exception as exc:  # noqa: BLE001 — the message is already saved; log and move on
        msg.email_error = f"{type(exc).__name__}: {str(exc)[:300]}"
    finally:
        if msg.email_error:
            logger.warning("contact_email_failed", contact_id=str(msg.id), error=msg.email_error)


@router.post("/contact", response_model=ContactAccepted, status_code=status.HTTP_201_CREATED)
@limiter.limit("5/hour")
async def submit_contact(
    request: Request,
    body: ContactCreate,
    db: AsyncSession = Depends(get_db),
):
    if body.website:
        # Bot filled the honeypot: pretend success, store nothing.
        return ContactAccepted()

    msg = ContactMessage(name=body.name, email=body.email, message=body.message)
    db.add(msg)
    await db.commit()  # saved before any email attempt, so nothing is lost

    await _email_club_inbox(db, msg)
    await db.commit()
    return ContactAccepted()
