"""Public 'stay in touch' form, reached from the link emailed at graduation."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.middleware import limiter
from app.db.session import get_db
from app.models.alumni import Alumnus
from app.schemas.alumni import StayInTouchSubmit, StayInTouchView
from app.services.alumni_email import hash_token
from app.services.alumni_work import apply_work_change

router = APIRouter(prefix="/alumni", tags=["web"])

_EXPIRED = "This link has expired or was replaced by a newer one. Reply to the email instead, or ask the club for a new link."


async def _by_token(db: AsyncSession, token: str) -> Alumnus:
    alum = (
        await db.execute(select(Alumnus)
            .options(selectinload(Alumnus.past_jobs))
            .where(Alumnus.invite_token_hash == hash_token(token)))
    ).scalar_one_or_none()
    if alum is None:
        raise HTTPException(status_code=404, detail=_EXPIRED)
    expires = alum.invite_expires_at
    if expires is not None and expires.tzinfo is None:  # SQLite (tests) drops the zone
        expires = expires.replace(tzinfo=timezone.utc)
    if expires is None or expires < datetime.now(timezone.utc):
        raise HTTPException(status_code=404, detail=_EXPIRED)
    return alum


def _view(alum: Alumnus) -> StayInTouchView:
    return StayInTouchView(
        first_name=alum.name.split()[0] if alum.name.strip() else "",
        personal_email=alum.personal_email,
        current_company=alum.current_company,
        current_title=alum.current_title,
        current_industry=alum.current_industry,
        location=alum.location,
        linkedin_url=alum.linkedin_url,
    )


@router.get("/stay-in-touch", response_model=StayInTouchView)
@limiter.limit("30/hour")
async def get_stay_in_touch(
    request: Request,
    token: str = Query(min_length=10, max_length=200),
    db: AsyncSession = Depends(get_db),
):
    return _view(await _by_token(db, token))


@router.post("/stay-in-touch", response_model=StayInTouchView)
@limiter.limit("10/hour")
async def submit_stay_in_touch(
    request: Request,
    body: StayInTouchSubmit,
    db: AsyncSession = Depends(get_db),
):
    alum = await _by_token(db, body.token)
    alum.personal_email = body.personal_email
    apply_work_change(alum, body.current_company, body.current_title)
    if body.current_industry:
        alum.current_industry = body.current_industry
    alum.location = body.location
    if body.linkedin_url:
        alum.linkedin_url = body.linkedin_url
    alum.responded_at = datetime.now(timezone.utc)
    await db.commit()
    return _view(alum)
