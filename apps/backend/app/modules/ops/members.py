import uuid

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm import joinedload  # noqa: I001 (kept separate to merge cleanly with #56)

from app.core.config import settings
from app.db.session import get_db
from app.models.membership import Membership, ProfileEditRequest
from app.models.user import AllowedEmail, User, UserRole
from app.modules.ops.deps import get_current_user, require_role
from app.schemas.member import (
    AbroadUpdate,
    MembershipCreate,
    MembershipDetail,
    MembershipPublic,
    MembershipUpdate,
    ProfileEditRequestCreate,
    ProfileEditRequestPublic,
    ProfileEditReview,
)

router = APIRouter(tags=["members"])

MEMBER_EDITABLE_FIELDS = {
    "bio", "interests", "campus_involvements", "professional_experience",
    "professional_is_interests", "hometown", "linkedin_url", "major", "grad_year",
}


async def _revalidate_member(user_id: str) -> None:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            await client.post(
                f"{settings.WEBSITE_URL}/api/revalidate",
                params={"secret": settings.REVALIDATE_SECRET, "tag": "members"},
            )
            await client.post(
                f"{settings.WEBSITE_URL}/api/revalidate",
                params={"secret": settings.REVALIDATE_SECRET, "tag": f"member-{user_id}"},
            )
    except httpx.HTTPError:
        pass


# ---------------------------------------------------------------------------
# Memberships
# ---------------------------------------------------------------------------

@router.get("/members", response_model=list[MembershipDetail])
async def list_members(
    cohort_id: uuid.UUID | None = None,
    active_only: bool = False,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    query = select(Membership).options(selectinload(Membership.user))
    if active_only:
        query = query.where(Membership.is_active == True)
    if cohort_id:
        query = query.where(Membership.cohort_id == cohort_id)
    result = await db.execute(query.order_by(Membership.display_order))
    members = result.scalars().all()
    return [
        {**{c.key: getattr(m, c.key) for c in m.__table__.columns}, "user_name": m.user.name, "user_email": m.user.email, "user_role": m.user.role.value}
        for m in members
    ]


@router.post("/members", response_model=MembershipPublic, status_code=status.HTTP_201_CREATED)
async def create_membership(
    body: MembershipCreate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    existing = await db.execute(
        select(Membership).where(
            Membership.user_id == body.user_id, Membership.cohort_id == body.cohort_id
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Member already exists in this cohort")

    membership = Membership(**body.model_dump())
    db.add(membership)
    await db.commit()
    await db.refresh(membership)
    return membership


class MemberInviteCreate(BaseModel):
    email: str
    name: str = ""
    cohort_id: uuid.UUID | None = None
    role_title: str = "Analyst"
    grad_year: str | None = None
    major: str | None = None


@router.post("/members/invite", response_model=MembershipPublic, status_code=status.HTTP_201_CREATED)
async def invite_member(
    body: MemberInviteCreate,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    email = body.email.strip().lower()

    # Add to allowlist if not already there
    allowed = await db.execute(select(AllowedEmail).where(AllowedEmail.email == email))
    if not allowed.scalar_one_or_none():
        db.add(AllowedEmail(email=email, added_by_id=current_user.id))

    # Find or create placeholder user
    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()
    if user is None:
        user = User(
            email=email,
            name=body.name or email.split("@")[0],
            google_sub=f"pending:{email}",
        )
        db.add(user)
        await db.flush()

    # Check for duplicate membership (only when cohort is specified)
    if body.cohort_id is not None:
        existing = await db.execute(
            select(Membership).where(Membership.user_id == user.id, Membership.cohort_id == body.cohort_id)
        )
        if existing.scalar_one_or_none():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Member already exists in this cohort")

    membership = Membership(
        user_id=user.id,
        cohort_id=body.cohort_id,
        role_title=body.role_title,
        grad_year=body.grad_year,
        major=body.major,
    )
    db.add(membership)
    await db.commit()
    await db.refresh(membership)
    return membership


@router.get("/members/{membership_id}", response_model=MembershipDetail)
async def get_membership(
    membership_id: uuid.UUID,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Membership)
        .options(selectinload(Membership.user))
        .where(Membership.id == membership_id)
    )
    m = result.scalar_one_or_none()
    if not m:
        raise HTTPException(status_code=404, detail="Membership not found")
    return {
        **{c.key: getattr(m, c.key) for c in m.__table__.columns},
        "user_name": m.user.name,
        "user_email": m.user.email,
        "user_role": m.user.role.value,
    }


@router.patch("/members/{membership_id}", response_model=MembershipPublic)
async def update_membership(
    membership_id: uuid.UUID,
    body: MembershipUpdate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Membership).options(selectinload(Membership.user)).where(Membership.id == membership_id)
    )
    membership = result.scalar_one_or_none()
    if not membership:
        raise HTTPException(status_code=404, detail="Membership not found")
    data = body.model_dump(exclude_none=True)
    if "name" in data:
        membership.user.name = data.pop("name")
    if "email" in data:
        new_email = data.pop("email").strip().lower()
        old_email = membership.user.email
        if new_email != old_email:
            # Update AllowedEmail: remove old, add new
            old_allowed = await db.execute(select(AllowedEmail).where(AllowedEmail.email == old_email))
            old_row = old_allowed.scalar_one_or_none()
            if old_row:
                await db.delete(old_row)
            new_allowed = await db.execute(select(AllowedEmail).where(AllowedEmail.email == new_email))
            if not new_allowed.scalar_one_or_none():
                db.add(AllowedEmail(email=new_email, added_by_id=membership.user_id))
            membership.user.email = new_email
    for field, value in data.items():
        setattr(membership, field, value)
    await db.commit()
    await db.refresh(membership)
    await _revalidate_member(str(membership.user_id))
    return membership


@router.delete("/members/{membership_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_membership(
    membership_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Membership).where(Membership.id == membership_id))
    membership = result.scalar_one_or_none()
    if not membership:
        raise HTTPException(status_code=404, detail="Membership not found")
    await db.delete(membership)
    await db.commit()


class HeadshotUpdate(BaseModel):
    headshot_url: str | None = None
    headshot_focal_x: float | None = None
    headshot_focal_y: float | None = None


@router.patch("/members/{membership_id}/headshot", response_model=MembershipPublic)
async def update_headshot(
    membership_id: uuid.UUID,
    body: HeadshotUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Any member can update their own headshot or focal point; directors can update anyone's."""
    result = await db.execute(select(Membership).where(Membership.id == membership_id))
    membership = result.scalar_one_or_none()
    if not membership:
        raise HTTPException(status_code=404, detail="Membership not found")

    is_director = current_user.role in (UserRole.director, UserRole.eboard)
    is_own = membership.user_id == current_user.id
    if not is_director and not is_own:
        raise HTTPException(status_code=403, detail="Not authorized")

    if body.headshot_url is not None:
        membership.headshot_url = body.headshot_url
    if body.headshot_focal_x is not None:
        membership.headshot_focal_x = max(0.0, min(100.0, body.headshot_focal_x))
    if body.headshot_focal_y is not None:
        membership.headshot_focal_y = max(0.0, min(100.0, body.headshot_focal_y))
    await db.commit()
    await db.refresh(membership)
    await _revalidate_member(str(membership.user_id))
    return membership


@router.patch("/members/{membership_id}/abroad", response_model=MembershipDetail)
async def set_abroad(
    membership_id: uuid.UUID,
    body: AbroadUpdate,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Eboard only: mark a member as studying abroad (or back on campus)."""
    result = await db.execute(
        select(Membership).options(joinedload(Membership.user)).where(Membership.id == membership_id)
    )
    m = result.scalar_one_or_none()
    if not m:
        raise HTTPException(status_code=404, detail="Membership not found")
    m.is_abroad = body.is_abroad
    location = (body.abroad_location or "").strip()
    m.abroad_location = (location or None) if body.is_abroad else None
    await db.commit()
    return {
        **{c.key: getattr(m, c.key) for c in m.__table__.columns},
        "user_name": m.user.name,
        "user_email": m.user.email,
        "user_role": m.user.role.value,
    }


# ---------------------------------------------------------------------------
# Profile edit requests (member submits, director reviews)
# ---------------------------------------------------------------------------

@router.post(
    "/members/{membership_id}/edit-requests",
    response_model=ProfileEditRequestPublic,
    status_code=status.HTTP_201_CREATED,
)
async def submit_edit_request(
    membership_id: uuid.UUID,
    body: ProfileEditRequestCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Membership).where(
            Membership.id == membership_id, Membership.user_id == current_user.id
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Membership not found")

    invalid = set(body.changes.keys()) - MEMBER_EDITABLE_FIELDS
    if invalid:
        raise HTTPException(status_code=400, detail=f"Fields not editable: {', '.join(invalid)}")

    if not body.changes:
        raise HTTPException(status_code=400, detail="No changes submitted")

    # One pending request per member: fold new edits into the open request so
    # the reviewer sees a single profile update with the latest value per field.
    for attempt in range(2):
        try:
            req = await _upsert_pending_edit(db, membership_id, body.changes)
            await db.commit()
            break
        except IntegrityError:
            # Two first submits raced past the lookup; the partial unique index
            # rejected the second insert. Retry once and it merges instead.
            await db.rollback()
            if attempt == 1:
                raise
    await db.refresh(req)
    return req


async def _upsert_pending_edit(
    db: AsyncSession, membership_id: uuid.UUID, changes: dict
) -> ProfileEditRequest:
    existing = (
        await db.execute(
            select(ProfileEditRequest)
            .where(
                ProfileEditRequest.membership_id == membership_id,
                ProfileEditRequest.status == "pending",
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if existing:
        # Reassign (not mutate in place) so SQLAlchemy flags the JSONB change.
        existing.changes = {**existing.changes, **changes}
        existing.submission_count += 1
        return existing
    req = ProfileEditRequest(membership_id=membership_id, changes=changes)
    db.add(req)
    await db.flush()
    return req


@router.get("/edit-requests", response_model=list[ProfileEditRequestPublic])
async def list_edit_requests(
    pending_only: bool = True,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    query = select(ProfileEditRequest)
    if pending_only:
        query = query.where(ProfileEditRequest.status == "pending")
    result = await db.execute(query.order_by(ProfileEditRequest.created_at))
    return result.scalars().all()


@router.patch("/edit-requests/{request_id}/review", response_model=ProfileEditRequestPublic)
async def review_edit_request(
    request_id: uuid.UUID,
    body: ProfileEditReview,
    current_user: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(ProfileEditRequest).where(ProfileEditRequest.id == request_id).with_for_update()
    )
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Already reviewed")

    if body.status not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="status must be 'approved' or 'rejected'")

    membership = None
    req.status = body.status
    req.reviewed_by_id = current_user.id
    req.reviewer_note = body.reviewer_note

    if body.status == "approved":
        m_result = await db.execute(
            select(Membership).where(Membership.id == req.membership_id)
        )
        membership = m_result.scalar_one_or_none()
        if membership:
            for field, value in req.changes.items():
                if field in MEMBER_EDITABLE_FIELDS:
                    setattr(membership, field, value)

    await db.commit()
    await db.refresh(req)
    if body.status == "approved" and membership:
        await _revalidate_member(str(membership.user_id))
    return req
