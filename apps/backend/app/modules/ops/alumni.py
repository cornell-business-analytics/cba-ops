"""Alumni database: graduate members out of the club and keep a way to reach them."""
import asyncio
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.session import get_db
from app.models.alumni import Alumnus
from app.models.membership import Membership
from app.models.user import User, UserRole
from app.modules.ops.deps import require_role
from app.modules.ops.members import _revalidate_member
from app.schemas.alumni import (
    AlumnusImportRow,
    AlumnusPublic,
    AlumnusUpdate,
    GraduateRequest,
    ImportPreview,
    ImportPreviewRequest,
    ImportPreviewRow,
    ImportRequest,
)
from app.services import alumni_import
from app.services.alumni_email import send_invite
from app.services.alumni_work import apply_work_change, replace_past_jobs

router = APIRouter(prefix="/alumni", tags=["alumni"])


async def _get_alum(db: AsyncSession, alumnus_id: uuid.UUID) -> Alumnus:
    alum = (
        await db.execute(
            select(Alumnus).options(selectinload(Alumnus.past_jobs)).where(Alumnus.id == alumnus_id)
        )
    ).scalar_one_or_none()
    if not alum:
        raise HTTPException(status_code=404, detail="Alumnus not found")
    return alum


@router.get("", response_model=list[AlumnusPublic])
async def list_alumni(
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Alumnus)
        .options(selectinload(Alumnus.past_jobs))
        .order_by(Alumnus.grad_year.desc().nulls_last(), Alumnus.name)
    )
    return result.scalars().all()


@router.post("/graduate", response_model=list[AlumnusPublic], status_code=status.HTTP_201_CREATED)
async def graduate_members(
    body: GraduateRequest,
    current_user: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Eboard only. Moves members to the alumni database: their memberships go
    inactive (off the public team page), their ops-tool login is turned off, and
    (by default) they get an email at their Cornell address asking for a
    personal one. Undo with POST /alumni/{id}/restore."""
    ids = list(dict.fromkeys(body.membership_ids))
    rows = (
        await db.execute(
            select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.id.in_(ids))
        )
    ).all()
    found = {m.id: (m, u) for m, u in rows}
    missing = [str(i) for i in ids if i not in found]
    if missing:
        raise HTTPException(status_code=404, detail=f"Membership not found: {', '.join(missing)}")
    if any(u.id == current_user.id for _, u in found.values()):
        raise HTTPException(status_code=400, detail="You can't move yourself to alumni.")

    user_ids = {u.id for _, u in found.values()}
    already = set(
        (await db.execute(select(Alumnus.user_id).where(Alumnus.user_id.in_(user_ids)))).scalars()
    )
    # Every membership of a graduating person goes inactive, not just the one picked.
    others = (
        await db.execute(select(Membership).where(Membership.user_id.in_(user_ids), Membership.is_active))
    ).scalars().all()

    now = datetime.now(timezone.utc)
    created: list[Alumnus] = []
    for mid in ids:
        m, u = found[mid]
        if u.id in already:
            continue
        already.add(u.id)
        alum = Alumnus(
            id=uuid.uuid4(),
            user_id=u.id,
            membership_id=m.id,
            name=u.name,
            cornell_email=u.email,
            grad_year=m.grad_year,
            last_role_title=m.role_title,
            major=m.major,
            headshot_url=m.headshot_url,
            linkedin_url=m.linkedin_url,
            graduated_at=now,
            past_jobs=[],
        )
        db.add(alum)
        created.append(alum)
        u.is_active = False
    graduating = {a.user_id for a in created}
    for m in others:
        if m.user_id in graduating:
            m.is_active = False
            m.is_abroad = False
            m.abroad_location = None
    await db.commit()  # graduation is saved before any email goes out

    if body.send_email:
        for alum in created:
            await send_invite(db, alum)
            await db.commit()

    # Take them off the public team page now rather than at the next cache expiry.
    await asyncio.gather(*(_revalidate_member(str(a.user_id)) for a in created))
    return created


def _match_key(name: str, grad_year: str | None) -> tuple[str, str]:
    return (" ".join(name.lower().split()), (grad_year or "").strip())


def _find_duplicate(row: AlumnusImportRow, by_email: dict, by_name: dict) -> Alumnus | None:
    for email in (row.cornell_email, row.personal_email):
        if email and email in by_email:
            return by_email[email]
    return by_name.get(_match_key(row.name, row.grad_year))


async def _existing_index(db: AsyncSession) -> tuple[dict, dict]:
    existing = (await db.execute(select(Alumnus))).scalars().all()
    by_email: dict[str, Alumnus] = {}
    by_name: dict[tuple[str, str], Alumnus] = {}
    for a in existing:
        for email in (a.cornell_email, a.personal_email):
            if email:
                by_email[email.lower()] = a
        by_name[_match_key(a.name, a.grad_year)] = a
    return by_email, by_name


@router.post("/import/preview", response_model=ImportPreview)
async def preview_import(
    body: ImportPreviewRequest,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Claude reads the CSV; nothing is saved. Rows that look like people already in
    the database are flagged so they can be left out."""
    rows, warnings = await alumni_import.parse_alumni_csv(body.csv_text)
    by_email, by_name = await _existing_index(db)
    out = []
    for row in rows:
        dup = _find_duplicate(row, by_email, by_name)
        out.append(
            ImportPreviewRow(
                **row.model_dump(),
                duplicate_of=dup.id if dup else None,
                duplicate_name=dup.name if dup else None,
            )
        )
    return ImportPreview(rows=out, warnings=warnings)


@router.post("/import", response_model=list[AlumnusPublic], status_code=status.HTTP_201_CREATED)
async def import_alumni(
    body: ImportRequest,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Save reviewed rows. Anyone already in the database (same email, or same name and
    class) is skipped, so importing the same file twice is safe."""
    by_email, by_name = await _existing_index(db)
    now = datetime.now(timezone.utc)
    created: list[Alumnus] = []
    for row in body.rows:
        if _find_duplicate(row, by_email, by_name):
            continue
        alum = Alumnus(
            id=uuid.uuid4(),
            graduated_at=now,
            work_updated_at=now if (row.current_company or row.current_title) else None,
            past_jobs=[],
            **row.model_dump(exclude={"past_jobs"}),
        )
        replace_past_jobs(alum, row.past_jobs)
        db.add(alum)
        created.append(alum)
        for email in (alum.cornell_email, alum.personal_email):
            if email:
                by_email[email] = alum
        by_name[_match_key(alum.name, alum.grad_year)] = alum
    await db.commit()
    return created


@router.patch("/{alumnus_id}", response_model=AlumnusPublic)
async def update_alumnus(
    alumnus_id: uuid.UUID,
    body: AlumnusUpdate,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    alum = await _get_alum(db, alumnus_id)
    data = body.model_dump(exclude_unset=True)
    if "past_jobs" in data:
        replace_past_jobs(alum, body.past_jobs or [])
        data.pop("past_jobs")
    if "current_company" in data or "current_title" in data:
        changed = apply_work_change(
            alum,
            data.pop("current_company", alum.current_company),
            data.pop("current_title", alum.current_title),
        )
        if changed:  # whoever typed the new job just looked it up
            alum.linkedin_checked_at = alum.work_updated_at
    for field, value in data.items():
        setattr(alum, field, value)
    await db.commit()
    return alum


class BulkChecked(BaseModel):
    ids: list[uuid.UUID] = Field(min_length=1, max_length=2000)


@router.post("/linkedin-checked", response_model=dict)
async def mark_many_linkedin_checked(
    body: BulkChecked,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Mark several alumni's LinkedIn as checked at once."""
    now = datetime.now(timezone.utc)
    alumni = (await db.execute(select(Alumnus).where(Alumnus.id.in_(body.ids)))).scalars().all()
    for alum in alumni:
        alum.linkedin_checked_at = now
    await db.commit()
    return {"updated": len(alumni)}


@router.post("/{alumnus_id}/linkedin-checked", response_model=AlumnusPublic)
async def mark_linkedin_checked(
    alumnus_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.director)),
    db: AsyncSession = Depends(get_db),
):
    """Someone looked at their LinkedIn and their info is up to date."""
    alum = await _get_alum(db, alumnus_id)
    alum.linkedin_checked_at = datetime.now(timezone.utc)
    await db.commit()
    return alum


@router.post("/{alumnus_id}/resend", response_model=AlumnusPublic)
async def resend_invite(
    alumnus_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Send the stay-in-touch email again (with a fresh link)."""
    alum = await _get_alum(db, alumnus_id)
    await send_invite(db, alum)
    await db.commit()
    return alum


@router.post("/{alumnus_id}/restore", status_code=status.HTTP_204_NO_CONTENT)
async def restore_member(
    alumnus_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Undo a graduation: reactivate their login and membership, drop the alumni record."""
    alum = await _get_alum(db, alumnus_id)
    if alum.user_id is None or alum.membership_id is None:
        raise HTTPException(
            status_code=409, detail="Their member account no longer exists, so they can't be restored."
        )
    user = await db.get(User, alum.user_id)
    membership = await db.get(Membership, alum.membership_id)
    if user is None or membership is None:
        raise HTTPException(
            status_code=409, detail="Their member account no longer exists, so they can't be restored."
        )
    user.is_active = True
    membership.is_active = True
    await db.delete(alum)
    await db.commit()
    await _revalidate_member(str(user.id))


@router.delete("/{alumnus_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_alumnus(
    alumnus_id: uuid.UUID,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Remove someone from the alumni database (e.g. they asked us to)."""
    alum = await _get_alum(db, alumnus_id)
    await db.delete(alum)
    await db.commit()
