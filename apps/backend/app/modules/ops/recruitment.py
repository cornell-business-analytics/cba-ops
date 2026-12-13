"""
Coffee chat recruitment: Google Sheets import, pairing UI, Gmail send.
"""
import base64
import difflib
import re
import uuid
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.core.config import settings
from app.core.security import create_oauth_state, verify_oauth_state
from app.db.session import get_db, get_write_db
from app.models.membership import Membership
from app.models.recruitment import CoffeeChatApplicant, CoffeeChatEvaluation, CycleParticipant, GmailToken, RecruitmentCycle
from app.models.user import User, UserRole
from app.modules.ops.deps import ROLE_ORDER, get_current_user, require_role

router = APIRouter(prefix="/recruitment", tags=["recruitment"])

GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GMAIL_OAUTH_PURPOSE = "gmail_oauth"
GMAIL_SCOPES = "https://mail.google.com/ https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _grad_date_to_year(grad_date: str) -> str:
    """Converts a grad date string (e.g. 'Spring 2028') or plain year (e.g. '2026') to a class label."""
    now = datetime.now(timezone.utc)
    # Determine current academic year — fall semester starts Aug 1
    academic_year = now.year if now.month >= 8 else now.year - 1

    s = str(grad_date).strip()

    # Plain 4-digit year
    if s.isdigit():
        delta = int(s) - academic_year
        mapping = {1: "senior", 2: "junior", 3: "sophomore", 4: "freshman"}
        return mapping.get(delta, s)

    # "Season YYYY" format
    season_mapping = {
        "Spring": 0,
        "Fall": -1,
    }
    for season, offset in season_mapping.items():
        if s.startswith(season):
            try:
                year = int(s.split()[-1]) + offset
                delta = year - academic_year
                label_map = {1: "senior", 2: "junior", 3: "sophomore", 4: "freshman"}
                return label_map.get(delta, s)
            except (ValueError, IndexError):
                pass

    return s


async def _get_valid_token(db: AsyncSession, user_id: uuid.UUID) -> GmailToken:
    result = await db.execute(select(GmailToken).where(GmailToken.user_id == user_id))
    token = result.scalar_one_or_none()
    if not token:
        raise HTTPException(status_code=503, detail="Gmail not connected. Connect your Gmail account in Recruitment settings.")

    # Refresh if expired
    if token.token_expiry and datetime.now(timezone.utc) >= token.token_expiry:
        async with httpx.AsyncClient() as client:
            resp = await client.post(GOOGLE_TOKEN_URL, data={
                "client_id": settings.GMAIL_CLIENT_ID,
                "client_secret": settings.GMAIL_CLIENT_SECRET,
                "refresh_token": token.refresh_token,
                "grant_type": "refresh_token",
            })
        if resp.status_code != 200:
            raise HTTPException(status_code=503, detail="Failed to refresh Gmail token. Please reconnect.")
        data = resp.json()
        token.access_token = data["access_token"]
        if "expires_in" in data:
            from datetime import timedelta
            token.token_expiry = datetime.now(timezone.utc) + timedelta(seconds=data["expires_in"] - 60)
        await db.commit()

    return token


SHARED_SENDER = "cornellbusinessanalytics@gmail.com"


async def _get_canonical_token(db: AsyncSession, fallback_user_id: uuid.UUID) -> GmailToken:
    """Return the shared CBA Gmail token when it's connected, else the user's own token."""
    token = await get_shared_gmail_token(db)
    if not token:
        return await _get_valid_token(db, fallback_user_id)
    return token


async def get_shared_gmail_token(db: AsyncSession) -> GmailToken | None:
    """The club account's Gmail token (refreshed if expired), or None if it isn't connected.

    Raises HTTPException(503) if it is connected but Google refuses to refresh it.
    """
    # .first() rather than scalar_one_or_none(): several users may each have connected
    # the shared account, which would otherwise raise MultipleResultsFound.
    result = await db.execute(
        select(GmailToken)
        .where(GmailToken.account_email == SHARED_SENDER)
        .order_by(GmailToken.updated_at.desc())
    )
    token = result.scalars().first()
    if not token:
        return None

    if token.token_expiry and datetime.now(timezone.utc) >= token.token_expiry:
        async with httpx.AsyncClient() as client:
            resp = await client.post(GOOGLE_TOKEN_URL, data={
                "client_id": settings.GMAIL_CLIENT_ID,
                "client_secret": settings.GMAIL_CLIENT_SECRET,
                "refresh_token": token.refresh_token,
                "grant_type": "refresh_token",
            })
        if resp.status_code != 200:
            raise HTTPException(status_code=503, detail="Failed to refresh shared Gmail token. Please reconnect cornellbusinessanalytics@gmail.com in Recruitment settings.")
        data = resp.json()
        token.access_token = data["access_token"]
        if "expires_in" in data:
            from datetime import timedelta
            token.token_expiry = datetime.now(timezone.utc) + timedelta(seconds=data["expires_in"] - 60)
        await db.commit()

    return token


def _build_email(to: str, cc: str | None, subject: str, body_html: str) -> str:
    msg = MIMEMultipart()
    msg["to"] = "".join(to.split())
    if cc:
        msg["cc"] = "".join(cc.split())
    msg["subject"] = subject
    msg.attach(MIMEText(body_html, "html", "utf-8"))
    return base64.urlsafe_b64encode(msg.as_bytes()).decode()


async def _send_gmail(token: GmailToken, to: str, cc: str | None, subject: str, body_html: str) -> str:
    raw = _build_email(to, cc, subject, body_html)
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={"Authorization": f"Bearer {token.access_token}"},
            json={"raw": raw},
        )
    if resp.status_code not in (200, 201):
        raise HTTPException(
            status_code=502,
            detail=f"Gmail send failed (to={repr(to)}, cc={repr(cc)}): {resp.text}",
        )
    return resp.json().get("id", "")


def _render_pairing_body(body_template: str, applicant: CoffeeChatApplicant, member_first: str,
                          member_last: str, member_major: str, member_year: str,
                          sender_name: str, sender_title: str) -> str:
    applicant_first = applicant.name.split(" ")[0] if applicant.name else applicant.name
    applicant_year = _grad_date_to_year(applicant.grad_date or "")
    applicant_major = applicant.major or ""

    replacements = {
        "{{applicant_first}}": applicant_first,
        "{{applicant_year}}": applicant_year,
        "{{applicant_major}}": applicant_major,
        "{{member_first}}": member_first,
        "{{member_last}}": member_last,
        "{{member_year}}": member_year,
        "{{member_major}}": member_major,
        "{{sender_name}}": sender_name,
        "{{sender_title}}": sender_title,
    }
    result = body_template
    for k, v in replacements.items():
        result = result.replace(k, v)
    return result


def _render_rejection_body(body_template: str, applicant: CoffeeChatApplicant,
                            sender_name: str, sender_title: str) -> str:
    applicant_first = applicant.name.split(" ")[0] if applicant.name else applicant.name
    replacements = {
        "{{applicant_first}}": applicant_first,
        "{{sender_name}}": sender_name,
        "{{sender_title}}": sender_title,
    }
    result = body_template
    for k, v in replacements.items():
        result = result.replace(k, v)
    return result


DEFAULT_PAIRING_BODY = """<p>Hello {{applicant_first}},</p>
<p>Thank you for your interest in Cornell Business Analytics (CBA) at Cornell. According to the information you provided on the coffee chat form, you have been paired with {{member_first}} {{member_last}}, a {{member_year}} majoring in {{member_major}}, who is copied on this email. Please reach out to {{member_first}} with your availability for specific dates and times to schedule a meeting.</p>
<p>{{member_first}}, {{applicant_first}} is a {{applicant_year}} majoring in {{applicant_major}}.</p>
<p>Again, thank you for your interest in CBA. We hope to see your application this semester!</p>
<p>Best regards,</p>
<p><b>{{sender_name}}</b><br>{{sender_title}}</p>"""

DEFAULT_REJECTION_BODY = """<p>Hello {{applicant_first}},</p>
<p>Thank you for your interest in Cornell Business Analytics. We regret to inform you that our members no longer have adequate availability to field your coffee chat request before interview rounds start. We recognize that this is not ideal, so I invite you to reach out to me with any questions you have about CBA.</p>
<p>My apologies,</p>
<p><b>{{sender_name}}</b><br>{{sender_title}}</p>"""


# ---------------------------------------------------------------------------
# Gmail OAuth
# ---------------------------------------------------------------------------

@router.get("/gmail-auth-url")
async def gmail_auth_url(current_user: User = Depends(require_role(UserRole.director))):
    if not settings.GMAIL_CLIENT_ID:
        raise HTTPException(status_code=503, detail="GMAIL_CLIENT_ID not configured")
    state = create_oauth_state(str(current_user.id), GMAIL_OAUTH_PURPOSE)
    url = (
        f"{GOOGLE_AUTH_URL}"
        f"?client_id={settings.GMAIL_CLIENT_ID}"
        f"&redirect_uri={settings.GMAIL_REDIRECT_URI}"
        f"&response_type=code"
        f"&scope={GMAIL_SCOPES.replace(' ', '%20')}"
        f"&access_type=offline"
        f"&prompt=consent"
        f"&state={state}"
    )
    return {"url": url}


@router.get("/gmail-callback")
async def gmail_callback(code: str = Query(...), state: str = Query(default=""), db: AsyncSession = Depends(get_write_db)):
    # This endpoint is unauthenticated (Google redirects the browser here), so the only
    # thing tying the callback to a user is `state`. Trust it only if we signed it.
    subject = verify_oauth_state(state, GMAIL_OAUTH_PURPOSE)
    if subject is None:
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth state. Start the Gmail connection again.")
    try:
        user_id = uuid.UUID(subject)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid OAuth state.")
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None or not user.is_active or ROLE_ORDER[user.role] < ROLE_ORDER[UserRole.director]:
        raise HTTPException(status_code=403, detail="Not allowed to connect Gmail.")

    async with httpx.AsyncClient() as client:
        resp = await client.post(GOOGLE_TOKEN_URL, data={
            "code": code,
            "client_id": settings.GMAIL_CLIENT_ID,
            "client_secret": settings.GMAIL_CLIENT_SECRET,
            "redirect_uri": settings.GMAIL_REDIRECT_URI,
            "grant_type": "authorization_code",
        })
    if resp.status_code != 200:
        raise HTTPException(status_code=400, detail=f"Token exchange failed: {resp.text}")

    data = resp.json()
    from datetime import timedelta
    expiry = datetime.now(timezone.utc) + timedelta(seconds=data.get("expires_in", 3600) - 60)

    account_email = None
    async with httpx.AsyncClient() as client:
        info = await client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {data['access_token']}"},
        )
        if info.status_code == 200:
            account_email = info.json().get("email")

    result = await db.execute(select(GmailToken).where(GmailToken.user_id == user_id))
    token = result.scalar_one_or_none()
    if token:
        token.access_token = data["access_token"]
        token.refresh_token = data.get("refresh_token", token.refresh_token)
        token.token_expiry = expiry
        token.account_email = account_email
    else:
        token = GmailToken(
            user_id=user_id,
            access_token=data["access_token"],
            refresh_token=data.get("refresh_token", ""),
            token_expiry=expiry,
            account_email=account_email,
        )
        db.add(token)
    await db.commit()

    frontend_url = settings.ALLOWED_ORIGINS[0] if settings.ALLOWED_ORIGINS else "http://localhost:3000"
    return RedirectResponse(url=f"{frontend_url}/recruitment?gmail=connected")


@router.get("/gmail-status")
async def gmail_status(
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(GmailToken).where(GmailToken.user_id == current_user.id))
    token = result.scalar_one_or_none()
    if not token:
        return {"connected": False, "account_email": None}
    return {"connected": True, "account_email": token.account_email}


# ---------------------------------------------------------------------------
# Recruitment Cycles
# ---------------------------------------------------------------------------

class CycleCreate(BaseModel):
    name: str
    sheet_id: str | None = None
    sender_name: str = ""
    sender_title: str = "Director of Recruitment"


class CycleUpdate(BaseModel):
    name: str | None = None
    sheet_id: str | None = None
    evaluation_sheet_id: str | None = None
    sender_name: str | None = None
    sender_title: str | None = None
    pairing_subject: str | None = None
    pairing_body: str | None = None
    rejection_subject: str | None = None
    rejection_body: str | None = None
    is_active: bool | None = None
    column_mapping: dict | None = None


class CyclePublic(BaseModel):
    id: uuid.UUID
    name: str
    sheet_id: str | None
    evaluation_sheet_id: str | None = None
    sender_name: str
    sender_title: str
    pairing_subject: str
    pairing_body: str
    rejection_subject: str
    rejection_body: str
    is_active: bool
    column_mapping: dict
    applicant_count: int = 0
    model_config = {"from_attributes": True}


@router.get("/cycles", response_model=list[CyclePublic])
async def list_cycles(
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(RecruitmentCycle).order_by(RecruitmentCycle.created_at.desc())
    )
    cycles = result.scalars().all()
    # One grouped count instead of loading every applicant row per cycle.
    counts = dict(
        (
            await db.execute(
                select(CoffeeChatApplicant.cycle_id, func.count())
                .group_by(CoffeeChatApplicant.cycle_id)
            )
        ).all()
    )
    out = []
    for c in cycles:
        count = counts.get(c.id, 0)
        out.append(CyclePublic(
            id=c.id, name=c.name, sheet_id=c.sheet_id,
            sender_name=c.sender_name, sender_title=c.sender_title,
            pairing_subject=c.pairing_subject, pairing_body=c.pairing_body,
            rejection_subject=c.rejection_subject, rejection_body=c.rejection_body,
            evaluation_sheet_id=c.evaluation_sheet_id,
            is_active=c.is_active, column_mapping=c.column_mapping or {},
            applicant_count=count,
        ))
    return out


@router.post("/cycles", response_model=CyclePublic, status_code=201)
async def create_cycle(
    body: CycleCreate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    cycle = RecruitmentCycle(
        name=body.name,
        sheet_id=body.sheet_id,
        sender_name=body.sender_name,
        sender_title=body.sender_title,
        pairing_body=DEFAULT_PAIRING_BODY,
        rejection_body=DEFAULT_REJECTION_BODY,
    )
    db.add(cycle)
    await db.commit()
    await db.refresh(cycle)
    return CyclePublic(
        id=cycle.id, name=cycle.name, sheet_id=cycle.sheet_id,
        sender_name=cycle.sender_name, sender_title=cycle.sender_title,
        pairing_subject=cycle.pairing_subject, pairing_body=cycle.pairing_body,
        rejection_subject=cycle.rejection_subject, rejection_body=cycle.rejection_body,
        is_active=cycle.is_active, column_mapping=cycle.column_mapping or {},
        applicant_count=0,
    )


@router.patch("/cycles/{cycle_id}", response_model=CyclePublic)
async def update_cycle(
    cycle_id: uuid.UUID,
    body: CycleUpdate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = result.scalar_one_or_none()
    if not cycle:
        raise HTTPException(status_code=404, detail="Cycle not found")
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(cycle, field, value)
    await db.commit()
    await db.refresh(cycle)
    count_result = await db.execute(
        select(CoffeeChatApplicant).where(CoffeeChatApplicant.cycle_id == cycle.id)
    )
    count = len(count_result.scalars().all())
    return CyclePublic(
        id=cycle.id, name=cycle.name, sheet_id=cycle.sheet_id,
        sender_name=cycle.sender_name, sender_title=cycle.sender_title,
        pairing_subject=cycle.pairing_subject, pairing_body=cycle.pairing_body,
        rejection_subject=cycle.rejection_subject, rejection_body=cycle.rejection_body,
        is_active=cycle.is_active, column_mapping=cycle.column_mapping or {},
        applicant_count=count,
    )


# ---------------------------------------------------------------------------
# Import from Google Sheet
# ---------------------------------------------------------------------------

class ColumnMapping(BaseModel):
    name_col: str = "Full Name"
    email_col: str = "Cornell Email Address"
    grad_col: str = "Graduation Date"
    major_col: str = "Intended Major(s)"
    interest_col: str = "Fields of Interest"
    request_col: str = "Paired Member"
    timestamp_col: str = "Timestamp"  # Google Forms always prepends this column


def _extract_sheet_id(raw: str) -> str:
    """Accept either a bare sheet ID or a full Google Sheets URL and return just the ID."""
    raw = raw.strip()
    if "spreadsheets/d/" in raw:
        part = raw.split("spreadsheets/d/")[1]
        return part.split("/")[0].split("?")[0]
    return raw


@router.post("/cycles/{cycle_id}/import")
async def import_from_sheet(
    cycle_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = result.scalar_one_or_none()
    if not cycle:
        raise HTTPException(status_code=404, detail="Cycle not found")
    if not cycle.sheet_id:
        raise HTTPException(status_code=400, detail="No Google Sheet ID set for this cycle")

    # Read column mapping from stored cycle settings, falling back to defaults
    stored = cycle.column_mapping or {}
    defaults = ColumnMapping()
    mapping = ColumnMapping(
        name_col=stored.get("name_col", defaults.name_col),
        email_col=stored.get("email_col", defaults.email_col),
        grad_col=stored.get("grad_col", defaults.grad_col),
        major_col=stored.get("major_col", defaults.major_col),
        interest_col=stored.get("interest_col", defaults.interest_col),
        request_col=stored.get("request_col", defaults.request_col),
        timestamp_col=stored.get("timestamp_col", defaults.timestamp_col),
    )

    sheet_id = _extract_sheet_id(cycle.sheet_id)
    token = await _get_valid_token(db, current_user.id)

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.get(
                f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/A:ZZ",
                headers={"Authorization": f"Bearer {token.access_token}"},
            )
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Google Sheets request timed out. The sheet may be too large or slow to respond — try again.")
    if resp.status_code == 401:
        raise HTTPException(status_code=503, detail="Google token rejected. Please reconnect Gmail in Recruitment settings.")
    if resp.status_code == 403:
        raise HTTPException(
            status_code=502,
            detail="Permission denied — make sure the sheet is shared with the connected Gmail account.",
        )
    if resp.status_code == 404:
        raise HTTPException(status_code=502, detail="Sheet not found — check that the Sheet ID in settings is correct.")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Google Sheets error {resp.status_code}: {resp.text[:200]}")

    values = resp.json().get("values", [])
    if len(values) < 2:
        return {"imported": 0, "skipped": 0, "missing_cols": []}

    headers = [h.strip() for h in values[0]]
    rows = values[1:]

    def col(row: list, name: str) -> str:
        try:
            idx = headers.index(name)
            return row[idx].strip() if idx < len(row) else ""
        except ValueError:
            return ""

    # Warn about columns that weren't found in the sheet
    configured_cols = {
        "Name": mapping.name_col,
        "Email": mapping.email_col,
        "Grad Date": mapping.grad_col,
        "Major": mapping.major_col,
        "Fields of Interest": mapping.interest_col,
        "Requested Member": mapping.request_col,
        "Timestamp": mapping.timestamp_col,
    }
    missing_cols = [label for label, col_name in configured_cols.items() if col_name not in headers]

    # Load all existing applicants for this cycle upfront — one query instead of one per row
    existing_result = await db.execute(
        select(CoffeeChatApplicant).where(CoffeeChatApplicant.cycle_id == cycle_id)
    )
    existing_by_key: dict[str, CoffeeChatApplicant] = {
        a.row_key: a for a in existing_result.scalars().all() if a.row_key
    }

    imported = 0
    skipped = 0
    for i, row in enumerate(rows):
        email = "".join(col(row, mapping.email_col).split()).lower()
        if not email:
            skipped += 1
            continue
        if "@" not in email:
            email = f"{email}@cornell.edu"
        netid = email.split("@")[0]

        # Dedup key: netid + timestamp — allows same person to request multiple chats.
        # Fall back to row index only if timestamp col is missing entirely from headers.
        timestamp = col(row, mapping.timestamp_col) or str(i)
        row_key = f"{netid}_{timestamp}"[:200]

        existing_row = existing_by_key.get(row_key)
        if existing_row:
            existing_row.fields_of_interest = col(row, mapping.interest_col) or None
            skipped += 1
            continue

        applicant = CoffeeChatApplicant(
            cycle_id=cycle_id,
            name=col(row, mapping.name_col)[:200],
            email=email[:200],
            netid=netid[:50],
            grad_date=(col(row, mapping.grad_col) or None) and col(row, mapping.grad_col)[:50],
            major=(col(row, mapping.major_col) or None) and col(row, mapping.major_col)[:200],
            fields_of_interest=col(row, mapping.interest_col) or None,
            requested_member_raw=(col(row, mapping.request_col) or None) and col(row, mapping.request_col)[:200],
            row_key=row_key,
        )
        db.add(applicant)
        imported += 1

    await db.commit()
    return {"imported": imported, "skipped": skipped, "missing_cols": missing_cols}


@router.get("/cycles/{cycle_id}/sheet-columns")
async def get_sheet_columns(
    cycle_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Returns the header row from the sheet so the user can map columns."""
    result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = result.scalar_one_or_none()
    if not cycle or not cycle.sheet_id:
        raise HTTPException(status_code=400, detail="Cycle has no sheet ID")

    sheet_id = _extract_sheet_id(cycle.sheet_id)
    token = await _get_valid_token(db, current_user.id)
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/1:1",
            headers={"Authorization": f"Bearer {token.access_token}"},
        )
    if resp.status_code == 403:
        raise HTTPException(
            status_code=502,
            detail="Permission denied — make sure the sheet is shared with the connected Gmail account.",
        )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Google Sheets error: {resp.text}")

    values = resp.json().get("values", [[]])
    return {"columns": [h.strip() for h in (values[0] if values else [])]}


# ---------------------------------------------------------------------------
# Applicants
# ---------------------------------------------------------------------------

class ApplicantPublic(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    netid: str
    grad_date: str | None
    major: str | None
    fields_of_interest: str | None
    requested_member_raw: str | None
    notes: str | None
    paired_membership_id: uuid.UUID | None
    paired_member_name: str | None = None
    pairing_status: str
    gmail_message_id: str | None
    sent_at: datetime | None
    chat_outcome: str | None = None
    model_config = {"from_attributes": True}


class PairingUpdate(BaseModel):
    membership_id: uuid.UUID | None = None
    notes: str | None = None


@router.get("/cycles/{cycle_id}/applicants", response_model=list[ApplicantPublic])
async def list_applicants(
    cycle_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatApplicant)
        .options(selectinload(CoffeeChatApplicant.paired_membership).joinedload(Membership.user))
        .where(CoffeeChatApplicant.cycle_id == cycle_id, CoffeeChatApplicant.is_deleted == False)
        .order_by(CoffeeChatApplicant.created_at.desc())
    )
    applicants = result.scalars().all()
    out = []
    for a in applicants:
        member_name = None
        if a.paired_membership and a.paired_membership.user:
            member_name = a.paired_membership.user.name
        out.append(ApplicantPublic(
            id=a.id, name=a.name, email=a.email, netid=a.netid,
            grad_date=a.grad_date, major=a.major,
            fields_of_interest=a.fields_of_interest,
            requested_member_raw=a.requested_member_raw, notes=a.notes,
            paired_membership_id=a.paired_membership_id,
            paired_member_name=member_name,
            pairing_status=a.pairing_status,
            gmail_message_id=a.gmail_message_id, sent_at=a.sent_at,
            chat_outcome=a.chat_outcome,
        ))
    return out


@router.patch("/cycles/{cycle_id}/applicants/{applicant_id}/pairing")
async def update_pairing(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    body: PairingUpdate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.id == applicant_id,
            CoffeeChatApplicant.cycle_id == cycle_id,
        )
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")

    if body.membership_id is not None:
        applicant.paired_membership_id = body.membership_id
        applicant.chat_outcome = None  # new pairing, fresh chat
        if applicant.pairing_status == "unpaired":
            applicant.pairing_status = "paired"
    if body.notes is not None:
        applicant.notes = body.notes
    await db.commit()
    return {"ok": True}


@router.delete("/cycles/{cycle_id}/applicants/{applicant_id}/pairing")
async def remove_pairing(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.id == applicant_id,
            CoffeeChatApplicant.cycle_id == cycle_id,
        )
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    applicant.paired_membership_id = None
    applicant.chat_outcome = None
    applicant.pairing_status = "unpaired"
    await db.commit()
    return {"ok": True}


@router.get("/cycles/{cycle_id}/applicants/{applicant_id}/prior-pairings")
async def prior_pairings(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Return membership IDs this applicant has been paired with in any other cycle."""
    app_result = await db.execute(
        select(CoffeeChatApplicant.email).where(
            CoffeeChatApplicant.id == applicant_id,
            CoffeeChatApplicant.cycle_id == cycle_id,
        )
    )
    row = app_result.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Applicant not found")
    email = row

    prior_result = await db.execute(
        select(CoffeeChatApplicant.paired_membership_id)
        .where(
            CoffeeChatApplicant.email == email,
            CoffeeChatApplicant.cycle_id != cycle_id,
            CoffeeChatApplicant.paired_membership_id.is_not(None),
            CoffeeChatApplicant.pairing_status.in_(["paired", "sent"]),
        )
    )
    membership_ids = [str(mid) for (mid,) in prior_result.all()]
    return {"membership_ids": membership_ids}


@router.delete("/cycles/{cycle_id}/applicants/{applicant_id}", status_code=204)
async def delete_applicant(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.id == applicant_id,
            CoffeeChatApplicant.cycle_id == cycle_id,
        )
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    applicant.is_deleted = True
    await db.commit()


# ---------------------------------------------------------------------------
# Email sending
# ---------------------------------------------------------------------------

@router.post("/cycles/{cycle_id}/applicants/{applicant_id}/mark-sent")
async def mark_sent_manually(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Mark a coffee chat as sent without emailing — for manually handled pairings."""
    result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.id == applicant_id,
            CoffeeChatApplicant.cycle_id == cycle_id,
        )
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    applicant.pairing_status = "sent"
    applicant.sent_at = datetime.now(timezone.utc)
    await db.commit()
    return {"ok": True}


@router.post("/cycles/{cycle_id}/applicants/{applicant_id}/send-pairing-email")
async def send_pairing_email(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatApplicant)
        .options(selectinload(CoffeeChatApplicant.paired_membership).joinedload(Membership.user))
        .where(CoffeeChatApplicant.id == applicant_id, CoffeeChatApplicant.cycle_id == cycle_id)
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    if not applicant.paired_membership_id:
        raise HTTPException(status_code=400, detail="No member paired yet")
    if applicant.pairing_status == "sent":
        raise HTTPException(status_code=409, detail="Email already sent for this applicant")

    cycle_result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = cycle_result.scalar_one_or_none()

    member = applicant.paired_membership
    member_user = member.user
    member_first = member_user.name.split(" ")[0] if member_user.name else ""
    member_last = member_user.name.split(" ", 1)[1] if " " in (member_user.name or "") else ""
    member_major = member.major or ""
    member_year = _grad_date_to_year(member.grad_year or "")

    body_html = _render_pairing_body(
        cycle.pairing_body, applicant,
        member_first, member_last, member_major, member_year,
        current_user.name, cycle.sender_title,
    )

    token = await _get_valid_token(db, current_user.id)
    member_email = f"{member_user.email}"
    # Normalise applicant email — some applicants submit just their netid
    to_email = applicant.email if "@" in applicant.email else f"{applicant.netid}@cornell.edu"
    msg_id = await _send_gmail(
        token,
        to=to_email,
        cc=member_email,
        subject=cycle.pairing_subject,
        body_html=body_html,
    )

    applicant.pairing_status = "sent"
    applicant.gmail_message_id = msg_id
    applicant.sent_at = datetime.now(timezone.utc)
    await db.commit()
    return {"ok": True, "gmail_message_id": msg_id}


@router.post("/cycles/{cycle_id}/send-all-pairing-emails")
async def send_all_pairing_emails(
    cycle_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Send pairing emails to every applicant with status 'paired' in this cycle."""
    cycle_result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = cycle_result.scalar_one_or_none()
    if not cycle:
        raise HTTPException(status_code=404, detail="Cycle not found")

    paired_result = await db.execute(
        select(CoffeeChatApplicant)
        .options(selectinload(CoffeeChatApplicant.paired_membership).joinedload(Membership.user))
        .where(
            CoffeeChatApplicant.cycle_id == cycle_id,
            CoffeeChatApplicant.pairing_status == "paired",
            CoffeeChatApplicant.is_deleted == False,
        )
    )
    paired = paired_result.scalars().all()
    if not paired:
        return {"sent": 0, "failed": [], "skipped": 0}

    token = await _get_valid_token(db, current_user.id)

    sent = 0
    failed = []
    for applicant in paired:
        if not applicant.paired_membership_id or not applicant.paired_membership:
            failed.append({"applicant_name": applicant.name, "error": "No member paired"})
            continue

        member = applicant.paired_membership
        member_user = member.user
        member_first = member_user.name.split(" ")[0] if member_user.name else ""
        member_last = member_user.name.split(" ", 1)[1] if " " in (member_user.name or "") else ""
        member_major = member.major or ""
        member_year = _grad_date_to_year(member.grad_year or "")

        body_html = _render_pairing_body(
            cycle.pairing_body, applicant,
            member_first, member_last, member_major, member_year,
            current_user.name, cycle.sender_title,
        )

        to_email = applicant.email if "@" in applicant.email else f"{applicant.netid}@cornell.edu"
        try:
            msg_id = await _send_gmail(
                token,
                to=to_email,
                cc=member_user.email,
                subject=cycle.pairing_subject,
                body_html=body_html,
            )
            applicant.pairing_status = "sent"
            applicant.gmail_message_id = msg_id
            applicant.sent_at = datetime.now(timezone.utc)
            sent += 1
        except HTTPException as exc:
            failed.append({"applicant_name": applicant.name, "error": exc.detail})

    await db.commit()
    return {"sent": sent, "failed": failed, "skipped": len(failed)}


@router.post("/cycles/{cycle_id}/applicants/{applicant_id}/send-rejection-email")
async def send_rejection_email(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.id == applicant_id, CoffeeChatApplicant.cycle_id == cycle_id
        )
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    if applicant.pairing_status in ("sent", "rejected"):
        raise HTTPException(status_code=409, detail="Email already sent for this applicant")

    cycle_result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = cycle_result.scalar_one_or_none()

    body_html = _render_rejection_body(cycle.rejection_body, applicant, current_user.name, cycle.sender_title)

    token = await _get_valid_token(db, current_user.id)
    to_email = applicant.email if "@" in applicant.email else f"{applicant.netid}@cornell.edu"
    msg_id = await _send_gmail(
        token,
        to=to_email,
        cc=None,
        subject=cycle.rejection_subject,
        body_html=body_html,
    )

    applicant.pairing_status = "rejected"
    applicant.gmail_message_id = msg_id
    applicant.sent_at = datetime.now(timezone.utc)
    await db.commit()
    return {"ok": True, "gmail_message_id": msg_id}


@router.post("/cycles/{cycle_id}/applicants/{applicant_id}/reset-status")
async def reset_email_status(
    cycle_id: uuid.UUID,
    applicant_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.recruitment)),
    db: AsyncSession = Depends(get_db),
):
    """Recruitment+ — resets status so an email can be resent if needed."""
    result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.id == applicant_id, CoffeeChatApplicant.cycle_id == cycle_id
        )
    )
    applicant = result.scalar_one_or_none()
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    applicant.pairing_status = "paired" if applicant.paired_membership_id else "unpaired"
    applicant.gmail_message_id = None
    applicant.sent_at = None
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Coffee chat evaluations — member feedback imported from a Google Sheet
# ---------------------------------------------------------------------------

class EvalColumnMapping(BaseModel):
    eval_timestamp_col: str = "Timestamp"
    eval_member_name_col: str = "Member Name"
    eval_applicant_name_col: str = "Prospective Applicant Name"
    eval_applicant_email_col: str = "Prospective Applicant Email"
    eval_chat_date_col: str = "Date of Coffee Chat"
    eval_score_col: str = "Score:"
    eval_comments_col: str = "Comments - Describe your experience"


class EvaluationPublic(BaseModel):
    id: uuid.UUID
    cycle_id: uuid.UUID
    applicant_name: str
    applicant_email: str
    member_name: str
    chat_date: str | None
    score: float | None
    comments: str | None
    source: str = "form"  # "form" (Google Form import) or "ops" (written in My Coffee Chats)
    model_config = {"from_attributes": True}


@router.post("/cycles/{cycle_id}/evaluations/import")
async def import_evaluations(
    cycle_id: uuid.UUID,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    cycle = result.scalar_one_or_none()
    if not cycle:
        raise HTTPException(status_code=404, detail="Cycle not found")
    if not cycle.evaluation_sheet_id:
        raise HTTPException(status_code=400, detail="No evaluation Google Sheet ID set for this cycle")

    stored = cycle.column_mapping or {}
    defaults = EvalColumnMapping()
    mapping = EvalColumnMapping(
        eval_timestamp_col=stored.get("eval_timestamp_col", defaults.eval_timestamp_col),
        eval_member_name_col=stored.get("eval_member_name_col", defaults.eval_member_name_col),
        eval_applicant_name_col=stored.get("eval_applicant_name_col", defaults.eval_applicant_name_col),
        eval_applicant_email_col=stored.get("eval_applicant_email_col", defaults.eval_applicant_email_col),
        eval_chat_date_col=stored.get("eval_chat_date_col", defaults.eval_chat_date_col),
        eval_score_col=stored.get("eval_score_col", defaults.eval_score_col),
        eval_comments_col=stored.get("eval_comments_col", defaults.eval_comments_col),
    )

    sheet_id = _extract_sheet_id(cycle.evaluation_sheet_id)
    token = await _get_valid_token(db, current_user.id)

    async with httpx.AsyncClient() as client:
        resp = await client.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}/values/A:ZZ",
            headers={"Authorization": f"Bearer {token.access_token}"},
        )
    if resp.status_code == 403:
        raise HTTPException(
            status_code=502,
            detail="Permission denied — make sure the sheet is shared with the connected Gmail account.",
        )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Google Sheets error: {resp.text}")

    values = resp.json().get("values", [])
    if len(values) < 2:
        return {"imported": 0, "updated": 0, "skipped": 0, "missing_cols": []}

    headers = [h.strip() for h in values[0]]
    rows = values[1:]

    def col(row: list, name: str) -> str:
        # Exact match first, then prefix match for long form question headers
        try:
            idx = headers.index(name)
            return row[idx].strip() if idx < len(row) else ""
        except ValueError:
            # Try prefix match — Google Form question headers can be very long
            for i, h in enumerate(headers):
                if h.startswith(name):
                    return row[i].strip() if i < len(row) else ""
            return ""

    configured_cols = {
        "Timestamp": mapping.eval_timestamp_col,
        "Member Name": mapping.eval_member_name_col,
        "Applicant Name": mapping.eval_applicant_name_col,
        "Applicant Email": mapping.eval_applicant_email_col,
        "Chat Date": mapping.eval_chat_date_col,
        "Score": mapping.eval_score_col,
        "Comments": mapping.eval_comments_col,
    }
    missing_cols = [label for label, col_name in configured_cols.items() if not any(
        h == col_name or h.startswith(col_name) for h in headers
    )]

    # Load all existing evaluations for this cycle upfront — one query instead of one per row
    existing_evals_result = await db.execute(
        select(CoffeeChatEvaluation).where(CoffeeChatEvaluation.cycle_id == cycle_id)
    )
    existing_evals_by_key: dict[str, CoffeeChatEvaluation] = {
        e.row_key: e for e in existing_evals_result.scalars().all()
    }

    imported = updated = skipped = 0
    for i, row in enumerate(rows):
        applicant_email = col(row, mapping.eval_applicant_email_col).lower()
        member_name = col(row, mapping.eval_member_name_col)
        if not applicant_email or not member_name:
            skipped += 1
            continue

        timestamp = col(row, mapping.eval_timestamp_col) or str(i)
        row_key = f"{applicant_email}_{member_name}_{timestamp}"

        score_raw = col(row, mapping.eval_score_col)
        try:
            score = float(score_raw) if score_raw else None
        except ValueError:
            score = None

        existing_row = existing_evals_by_key.get(row_key)
        if existing_row:
            name_val = col(row, mapping.eval_applicant_name_col)[:200]
            date_val = col(row, mapping.eval_chat_date_col)[:100]
            if name_val:
                existing_row.applicant_name = name_val
            if date_val:
                existing_row.chat_date = date_val
            existing_row.score = score
            existing_row.comments = col(row, mapping.eval_comments_col) or None
            updated += 1
            continue

        evaluation = CoffeeChatEvaluation(
            cycle_id=cycle_id,
            row_key=row_key[:300],
            applicant_name=col(row, mapping.eval_applicant_name_col)[:200],
            applicant_email=applicant_email[:200],
            member_name=member_name[:200],
            chat_date=(col(row, mapping.eval_chat_date_col) or None)[:100] if col(row, mapping.eval_chat_date_col) else None,
            score=score,
            comments=col(row, mapping.eval_comments_col) or None,
        )
        db.add(evaluation)
        imported += 1

    await db.commit()
    return {"imported": imported, "updated": updated, "skipped": skipped, "missing_cols": missing_cols}


@router.get("/cycles/{cycle_id}/evaluations", response_model=list[EvaluationPublic])
async def list_evaluations(
    cycle_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(CoffeeChatEvaluation)
        .where(CoffeeChatEvaluation.cycle_id == cycle_id)
        .order_by(CoffeeChatEvaluation.applicant_email, CoffeeChatEvaluation.created_at)
    )
    return result.scalars().all()


# ---------------------------------------------------------------------------
# Cycle Participants
# ---------------------------------------------------------------------------

class CycleExclusionCreate(BaseModel):
    membership_id: uuid.UUID


class CycleExclusionPublic(BaseModel):
    id: uuid.UUID
    membership_id: uuid.UUID
    member_name: str
    model_config = {"from_attributes": True}


@router.get("/cycles/{cycle_id}/participants", response_model=list[CycleExclusionPublic])
async def list_exclusions(
    cycle_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Returns members opted OUT of auto-pairing for this cycle."""
    result = await db.execute(
        select(CycleParticipant)
        .where(CycleParticipant.cycle_id == cycle_id)
        .options(selectinload(CycleParticipant.membership).joinedload(Membership.user))
        .order_by(CycleParticipant.created_at)
    )
    rows = result.scalars().all()
    return [
        CycleExclusionPublic(
            id=p.id,
            membership_id=p.membership_id,
            member_name=p.membership.user.name,
        )
        for p in rows
    ]


@router.post("/cycles/{cycle_id}/participants", response_model=CycleExclusionPublic, status_code=201)
async def exclude_member(
    cycle_id: uuid.UUID,
    body: CycleExclusionCreate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Opt a member OUT of auto-pairing for this cycle."""
    cycle_result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    if not cycle_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Cycle not found")

    participant = CycleParticipant(cycle_id=cycle_id, membership_id=body.membership_id)
    db.add(participant)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Member already excluded from this cycle")
    await db.refresh(participant, ["membership"])
    await db.refresh(participant.membership, ["user"])
    await db.commit()
    return CycleExclusionPublic(
        id=participant.id,
        membership_id=participant.membership_id,
        member_name=participant.membership.user.name,
    )


@router.delete("/cycles/{cycle_id}/participants/{membership_id}", status_code=204)
async def include_member(
    cycle_id: uuid.UUID,
    membership_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Re-include a member in auto-pairing (remove from exclusion list)."""
    result = await db.execute(
        select(CycleParticipant).where(
            CycleParticipant.cycle_id == cycle_id,
            CycleParticipant.membership_id == membership_id,
        )
    )
    participant = result.scalar_one_or_none()
    if not participant:
        raise HTTPException(status_code=404, detail="Exclusion not found")
    await db.delete(participant)
    await db.commit()


# ---------------------------------------------------------------------------
# Auto-Pairing: scoring engine + greedy algorithm
# ---------------------------------------------------------------------------

_MAJOR_SYNONYMS: dict[str, str] = {
    "econ": "economics",
    "cs": "computer science",
    "aem": "applied economics and management",
    "applied economics": "applied economics and management",
    "info sci": "information science",
    "infosci": "information science",
    "math": "mathematics",
    "stats": "statistics",
    "ops research": "operations research",
    "orie": "operations research and information engineering",
}

_STOPWORDS = {
    "and", "the", "for", "with", "are", "was", "has", "have", "had", "not",
    "but", "that", "this", "from", "they", "been", "their", "more", "also",
}


def _normalize_major(raw: str) -> str:
    return _MAJOR_SYNONYMS.get(raw.strip().lower(), raw.strip().lower())


def _name_match_score(raw: str | None, member_name: str) -> float:
    if not raw or not member_name:
        return 0.0
    raw_lower = raw.strip().lower()
    member_lower = member_name.strip().lower()
    ratio = difflib.SequenceMatcher(None, raw_lower, member_lower).ratio()
    # Boost if any token of raw exactly matches any token of member_name
    raw_tokens = set(raw_lower.split())
    member_tokens = set(member_lower.split())
    if raw_tokens & member_tokens:
        ratio = max(ratio, 0.8)
    return ratio


def _major_score(app_major: str | None, member_major: str | None) -> float:
    if not app_major or not member_major:
        return 0.0
    def tokenize(s: str) -> set[str]:
        parts = re.split(r"[+,/&\s]+", s)
        return {_normalize_major(p) for p in parts if p.strip()}
    app_tokens = tokenize(app_major)
    mem_tokens = tokenize(member_major)
    if not app_tokens or not mem_tokens:
        return 0.0
    intersection = app_tokens & mem_tokens
    union = app_tokens | mem_tokens
    return len(intersection) / len(union)


def _interest_score(app_interests: str | None, member_interests: str | None, member_exp: str | None) -> float:
    app_text = (app_interests or "").lower()
    mem_text = ((member_interests or "") + " " + (member_exp or "")).lower()
    if not app_text.strip() or not mem_text.strip():
        return 0.0
    app_tokens = set(re.findall(r"\b[a-z]{3,}\b", app_text)) - _STOPWORDS
    mem_tokens = set(re.findall(r"\b[a-z]{3,}\b", mem_text)) - _STOPWORDS
    if not app_tokens or not mem_tokens:
        return 0.0
    intersection = app_tokens & mem_tokens
    union = app_tokens | mem_tokens
    return len(intersection) / len(union)


def _compute_static_score(
    applicant: CoffeeChatApplicant,
    member: "Membership",
    weights: dict[str, float],
) -> float:
    user = member.user
    return (
        weights.get("requested_match", 1.0) * _name_match_score(applicant.requested_member_raw, user.name)
        + weights.get("major_similarity", 0.4) * _major_score(applicant.major, member.major)
        + weights.get("interest_overlap", 0.3) * _interest_score(
            applicant.fields_of_interest, member.interests, member.professional_experience
        )
    )


def _run_greedy(
    unpaired: list[CoffeeChatApplicant],
    members: list["Membership"],
    weights: dict[str, float],
    excluded_ids: set[uuid.UUID] | None = None,
    max_pairings: int = 1,
) -> list[tuple[uuid.UUID, uuid.UUID, float]]:
    excluded_ids = excluded_ids or set()
    eligible = [m for m in members if m.id not in excluded_ids]
    if not eligible:
        return []

    load_weight = weights.get("load_balance", 0.2)

    # Pre-compute static score matrix
    static: dict[uuid.UUID, dict[uuid.UUID, float]] = {
        a.id: {m.id: _compute_static_score(a, m, weights) for m in eligible}
        for a in unpaired
    }

    slots = {m.id: max_pairings for m in eligible}
    assigned_count: dict[uuid.UUID, int] = {m.id: 0 for m in eligible}
    assigned_applicants: set[uuid.UUID] = set()
    assignments: list[tuple[uuid.UUID, uuid.UUID, float]] = []

    while True:
        best_score = -1.0
        best: tuple[uuid.UUID, uuid.UUID, float] | None = None

        for a in unpaired:
            if a.id in assigned_applicants:
                continue
            for m in eligible:
                mid = m.id
                if slots.get(mid, 0) <= 0:
                    continue
                effective = static[a.id][mid] - load_weight * assigned_count[mid]
                if effective > best_score:
                    best_score = effective
                    best = (a.id, mid, effective)

        if best is None:
            break

        a_id, m_id, score = best
        assignments.append(best)
        assigned_applicants.add(a_id)
        slots[m_id] -= 1
        assigned_count[m_id] += 1

    return assignments


# ---------------------------------------------------------------------------
# Auto-Pair endpoint
# ---------------------------------------------------------------------------

class AutoPairWeights(BaseModel):
    requested_match: float = 1.0
    major_similarity: float = 0.4
    interest_overlap: float = 0.3
    load_balance: float = 0.2


class AutoPairRequest(BaseModel):
    weights: AutoPairWeights = AutoPairWeights()
    excluded_membership_ids: list[uuid.UUID] = []


class AutoPairSuggestion(BaseModel):
    applicant_id: uuid.UUID
    applicant_name: str
    applicant_major: str | None
    applicant_grad_date: str | None
    applicant_interests: str | None
    applicant_requested: str | None
    membership_id: uuid.UUID
    member_name: str
    member_major: str | None
    member_grad_year: str | None
    score: float
    previously_paired: bool = False


@router.post("/cycles/{cycle_id}/auto-pair", response_model=list[AutoPairSuggestion])
async def auto_pair(
    cycle_id: uuid.UUID,
    body: AutoPairRequest,
    preview: bool = Query(default=False),
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    cycle_result = await db.execute(select(RecruitmentCycle).where(RecruitmentCycle.id == cycle_id))
    if not cycle_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Cycle not found")

    unpaired_result = await db.execute(
        select(CoffeeChatApplicant).where(
            CoffeeChatApplicant.cycle_id == cycle_id,
            CoffeeChatApplicant.pairing_status == "unpaired",
            CoffeeChatApplicant.is_deleted == False,
        )
    )
    unpaired = unpaired_result.scalars().all()

    # Load all active members with user info
    member_result = await db.execute(
        select(Membership)
        .where(Membership.is_active == True)
        .options(joinedload(Membership.user))
    )
    all_members = member_result.scalars().all()

    # Load cycle-level exclusions
    excl_result = await db.execute(
        select(CycleParticipant.membership_id).where(CycleParticipant.cycle_id == cycle_id)
    )
    cycle_excluded = {row for (row,) in excl_result.all()}

    # Combine cycle-level + per-run exclusions
    excluded_ids = cycle_excluded | set(body.excluded_membership_ids)
    weights = body.weights.model_dump()
    assignments = _run_greedy(list(unpaired), list(all_members), weights, excluded_ids)

    # Build lookup maps
    applicant_map = {a.id: a for a in unpaired}
    member_map = {m.id: m for m in all_members}

    # Load prior pairings for emails of unpaired applicants (across other cycles)
    applicant_emails = [a.email for a in unpaired]
    prior_result = await db.execute(
        select(CoffeeChatApplicant.email, CoffeeChatApplicant.paired_membership_id)
        .where(
            CoffeeChatApplicant.email.in_(applicant_emails),
            CoffeeChatApplicant.cycle_id != cycle_id,
            CoffeeChatApplicant.paired_membership_id.is_not(None),
            CoffeeChatApplicant.pairing_status.in_(["paired", "sent"]),
        )
    )
    # Map email → set of membership_ids they've been paired with before
    prior_by_email: dict[str, set[uuid.UUID]] = {}
    for email, mid in prior_result.all():
        prior_by_email.setdefault(email, set()).add(mid)

    suggestions = [
        AutoPairSuggestion(
            applicant_id=a_id,
            applicant_name=applicant_map[a_id].name,
            applicant_major=applicant_map[a_id].major,
            applicant_grad_date=applicant_map[a_id].grad_date,
            applicant_interests=applicant_map[a_id].fields_of_interest,
            applicant_requested=applicant_map[a_id].requested_member_raw,
            membership_id=m_id,
            member_name=member_map[m_id].user.name,
            member_major=member_map[m_id].major,
            member_grad_year=member_map[m_id].grad_year,
            score=round(score, 4),
            previously_paired=m_id in prior_by_email.get(applicant_map[a_id].email, set()),
        )
        for a_id, m_id, score in assignments
    ]

    if not preview:
        for a_id, m_id, _ in assignments:
            applicant = applicant_map[a_id]
            applicant.paired_membership_id = m_id
            applicant.chat_outcome = None
            applicant.pairing_status = "paired"
        await db.commit()

    return suggestions
