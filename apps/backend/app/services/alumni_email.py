"""The 'stay in touch' email sent to a member's Cornell address when they graduate."""
import base64
import hashlib
import html
import secrets
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

import httpx
import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.alumni import Alumnus

logger = structlog.get_logger()

INVITE_VALID_FOR = timedelta(days=180)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_invite_link(alum: Alumnus) -> str:
    """Give the alumnus a fresh link token (any older link stops working)."""
    token = secrets.token_urlsafe(32)
    alum.invite_token_hash = hash_token(token)
    alum.invite_expires_at = datetime.now(timezone.utc) + INVITE_VALID_FOR
    return f"{settings.PUBLIC_WEBSITE_URL.rstrip('/')}/alumni/stay-in-touch?token={token}"


def build_invite_email(alum: Alumnus, link: str, sender: str) -> str:
    first = alum.name.split()[0] if alum.name.strip() else "there"
    msg = EmailMessage()
    msg["To"] = alum.cornell_email
    msg["From"] = f"Cornell Business Analytics <{sender}>"
    msg["Subject"] = f"Congrats, {first}! Let's stay in touch"
    text = (
        f"Hi {first},\n\n"
        "Congratulations on graduating, and thank you for everything you gave to CBA.\n\n"
        "We'd love to keep you in the loop after Cornell: alumni events, recruiting, and "
        "the occasional update from the club. Your Cornell address won't be around forever, "
        "so could you share a personal email? It takes 30 seconds:\n\n"
        f"{link}\n\n"
        "Or just reply to this email with it.\n\n"
        "Best,\nCornell Business Analytics"
    )
    msg.set_content(text)
    f, lk = html.escape(first), html.escape(link, quote=True)
    msg.add_alternative(
        f"""<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:520px">
<p>Hi {f},</p>
<p>Congratulations on graduating, and thank you for everything you gave to CBA.</p>
<p>We'd love to keep you in the loop after Cornell: alumni events, recruiting, and the occasional
update from the club. Your Cornell address won't be around forever, so could you share a personal
email? It takes 30 seconds.</p>
<p><a href="{lk}" style="display:inline-block;background:#1B7A3C;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold">Share my personal email</a></p>
<p>Or just reply to this email with it.</p>
<p>Best,<br>Cornell Business Analytics</p>
</div>""",
        subtype="html",
    )
    return base64.urlsafe_b64encode(msg.as_bytes()).decode()


async def send_invite(db: AsyncSession, alum: Alumnus) -> None:
    """Best effort: records success or the error on the row; never raises."""
    # Imported here: the recruitment module is large and imports a lot.
    from app.modules.ops.recruitment import SHARED_SENDER, get_shared_gmail_token

    if not alum.cornell_email:
        alum.invite_error = "No Cornell email on file to send to."
        return
    try:
        token = await get_shared_gmail_token(db)
        if token is None:
            alum.invite_error = (
                f"{SHARED_SENDER} Gmail isn't connected. Connect it in Recruitment, then resend."
            )
            return
        link = new_invite_link(alum)
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                headers={"Authorization": f"Bearer {token.access_token}"},
                json={"raw": build_invite_email(alum, link, SHARED_SENDER)},
            )
        if resp.status_code in (200, 201):
            alum.invite_sent_at = datetime.now(timezone.utc)
            alum.invite_error = None
        else:
            alum.invite_error = f"Gmail send failed: HTTP {resp.status_code} {resp.text[:300]}"
    except Exception as exc:  # noqa: BLE001 — graduation already saved; record and move on
        detail = getattr(exc, "detail", None) or str(exc)
        alum.invite_error = f"{type(exc).__name__}: {str(detail)[:300]}"
    finally:
        if alum.invite_error:
            logger.warning("alumni_invite_failed", alumnus_id=str(alum.id), error=alum.invite_error)

