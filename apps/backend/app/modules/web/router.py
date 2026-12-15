import logging
import uuid
from datetime import UTC, datetime

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from PIL import UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.config import settings
from app.db.session import get_db
from app.models.membership import Membership
from app.models.org import Event, EventType
from app.models.page import Page, PageStatus
from app.models.setting import SiteSetting
from app.schemas.event import EventPublic
from app.schemas.member import MemberPublic
from app.schemas.page import PagePublic
from app.services.images import THUMB_WIDTHS, make_thumbnail
from app.services.storage import is_private, r2_client, verify_signature

router = APIRouter(tags=["web"])
logger = logging.getLogger(__name__)


_IMMUTABLE = {"Cache-Control": "public, max-age=31536000, immutable"}
# Signed links: browser may cache until the link expires; shared caches may not.
_PRIVATE = {"Cache-Control": "private, max-age=86400"}


_r2 = r2_client  # sync endpoint below runs in FastAPI's threadpool


def _get(key: str):
    obj = _r2().get_object(Bucket=settings.R2_BUCKET_NAME, Key=key)
    return obj["Body"].read(), obj.get("ContentType", "application/octet-stream")


@router.get("/assets/{key:path}", include_in_schema=False)
def proxy_asset(
    key: str,
    w: int | None = Query(default=None),
    exp: str | None = Query(default=None),
    sig: str | None = Query(default=None),
):
    """Serve R2 assets through the backend using credentials — no public bucket access needed.

    `?w=N` returns a WebP thumbnail N px wide (N must be in THUMB_WIDTHS). The
    thumbnail is generated once, stored in R2 under thumbs/, and reused, so
    avatars and team-grid photos don't download multi-MB originals.
    """
    if not settings.R2_ACCESS_KEY_ID:
        raise HTTPException(status_code=503, detail="Asset storage not configured")
    # Applicant photos need a signed link from the ops API (see storage.asset_url).
    # Same 404 as a missing file, so the endpoint doesn't reveal which keys exist.
    private = is_private(key)
    # Stored thumbnails are only reachable through their original's signed link.
    if private and (key.startswith("thumbs/") or not verify_signature(key, exp, sig)):
        raise HTTPException(status_code=404, detail="Asset not found")
    headers = _PRIVATE if private else _IMMUTABLE
    if w is not None and w not in THUMB_WIDTHS:
        raise HTTPException(status_code=400, detail=f"w must be one of {list(THUMB_WIDTHS)}")

    if w is not None and key.startswith("uploads/"):
        thumb_key = f"thumbs/w{w}/{key}.webp"
        try:
            body, _ = _get(thumb_key)
            return Response(content=body, media_type="image/webp", headers=headers)
        except ClientError as e:
            if e.response["Error"]["Code"] not in ("NoSuchKey", "404"):
                raise HTTPException(status_code=502, detail="Could not fetch asset") from e
        # First request for this size: build it from the original and store it.
        try:
            original, content_type = _get(key)
        except ClientError as e:
            if e.response["Error"]["Code"] in ("NoSuchKey", "404"):
                raise HTTPException(status_code=404, detail="Asset not found") from e
            raise HTTPException(status_code=502, detail="Could not fetch asset") from e
        try:
            thumb = make_thumbnail(original, w)
        except (UnidentifiedImageError, OSError):
            # Not an image we can resize: serve the original untouched.
            return Response(content=original, media_type=content_type, headers=headers)
        try:
            _r2().put_object(
                Bucket=settings.R2_BUCKET_NAME, Key=thumb_key, Body=thumb,
                ContentType="image/webp", CacheControl=_IMMUTABLE["Cache-Control"],
            )
        except ClientError:
            logger.warning("thumbnail store failed for %s", thumb_key)
        return Response(content=thumb, media_type="image/webp", headers=headers)

    try:
        body, content_type = _get(key)
    except ClientError as e:
        if e.response["Error"]["Code"] in ("NoSuchKey", "404"):
            raise HTTPException(status_code=404, detail="Asset not found") from e
        raise HTTPException(status_code=502, detail="Could not fetch asset") from e
    return Response(content=body, media_type=content_type, headers=headers)


@router.get("/health")
async def web_health():
    return {"status": "ok"}


@router.get("/members/{member_id}", response_model=MemberPublic)
async def get_member(
    member_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Membership)
        .where(Membership.user_id == member_id, Membership.is_active == True)
        .options(joinedload(Membership.user), joinedload(Membership.cohort))
        .order_by(Membership.display_order)
        .limit(1)
    )
    m = result.scalar_one_or_none()
    if not m:
        raise HTTPException(status_code=404, detail="Member not found")
    if (m.website_role or m.user.role.value) == "hidden":
        raise HTTPException(status_code=404, detail="Member not found")
    return MemberPublic(
        id=m.user.id,
        name=m.user.name,
        email=m.user.email,
        role=m.user.role.value,
        role_title=m.role_title,
        is_active=m.is_active,
        major=m.major,
        grad_year=m.grad_year,
        hometown=m.hometown,
        campus_involvements=m.campus_involvements,
        professional_experience=m.professional_experience,
        professional_is_interests=m.professional_is_interests,
        interests=m.interests,
        bio=m.bio,
        headshot_url=m.headshot_url,
        headshot_focal_x=m.headshot_focal_x,
        headshot_focal_y=m.headshot_focal_y,
        linkedin_url=m.linkedin_url,
        cohort_semester=m.cohort.semester if m.cohort else "",
    )


@router.get("/members", response_model=list[MemberPublic])
async def get_members(
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Membership)
        .where(Membership.is_active == True)
        .options(joinedload(Membership.user), joinedload(Membership.cohort))
        .order_by(Membership.display_order)
    )
    memberships = result.scalars().all()

    out = []
    for m in memberships:
        effective_role = m.website_role or m.user.role.value
        if effective_role == "hidden":
            continue
        # Abroad members show in the team page's "Abroad" section; their real
        # position is kept and comes back when eboard clears the flag.
        if m.is_abroad:
            effective_role = "abroad"
        out.append(MemberPublic(
            id=m.user.id,
            name=m.user.name,
            email=m.user.email,
            role=effective_role,
            role_title=m.role_title,
            is_active=m.is_active,
            major=m.major,
            grad_year=m.grad_year,
            hometown=m.hometown,
            campus_involvements=m.campus_involvements,
            professional_experience=m.professional_experience,
            professional_is_interests=m.professional_is_interests,
            interests=m.interests,
            bio=m.bio,
            headshot_url=m.headshot_url,
            headshot_focal_x=m.headshot_focal_x,
            headshot_focal_y=m.headshot_focal_y,
            linkedin_url=m.linkedin_url,
            cohort_semester=m.cohort.semester if m.cohort else "",
        ))
    return out


@router.get("/events", response_model=list[EventPublic])
async def get_events(
    type: EventType | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    from sqlalchemy import Date as SADate
    from sqlalchemy import cast, func, or_
    now = datetime.now(UTC)
    today = cast(func.timezone("America/New_York", now), SADate)
    query = (
        select(Event)
        .where(
            Event.is_published == True,
            or_(Event.is_pinned == True, cast(func.timezone("America/New_York", Event.event_date), SADate) >= today),
            or_(Event.unpublish_at.is_(None), Event.unpublish_at > now),
        )
        .order_by(Event.event_date)
    )
    if type:
        query = query.where(Event.type == type)

    result = await db.execute(query)
    return result.scalars().all()


@router.get("/recruitment-steps")
async def get_recruitment_steps(
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(SiteSetting).where(SiteSetting.key == "recruitment_steps"))
    row = result.scalar_one_or_none()
    return row.value if row else []


@router.get("/recruitment-no-events-message")
async def get_recruitment_no_events_message(
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(SiteSetting).where(SiteSetting.key == "recruitment_no_events_message"))
    row = result.scalar_one_or_none()
    return {"message": row.value if row else ""}


@router.get("/pages/{slug}", response_model=PagePublic)
async def get_page(
    slug: str,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Page).where(Page.slug == slug, Page.status == PageStatus.published)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")
    return page
