"""Diversity data: members report their own; e-board sees totals only.

Privacy rules, enforced here and nowhere else:
- A member can read and change only their own answers (/me).
- The summary is e-board only, counts active members only, and hides any group
  smaller than MIN_GROUP so no one can be singled out.
- Individual answers are never returned to anyone but their owner.
"""
from collections import Counter
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, NonNegativeInt, field_validator, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models.demographics import MemberDemographics
from app.models.membership import Membership
from app.models.setting import SiteSetting
from app.models.user import User, UserRole
from app.modules.ops.deps import get_current_user, require_role

router = APIRouter(prefix="/demographics", tags=["demographics"])

MIN_GROUP = 3

# Categories follow Cornell's / IPEDS reporting so the comparison is like for like.
Gender = Literal["woman", "man", "non_binary", "self_describe", "prefer_not"]
RACES = ("asian", "black", "hispanic", "white", "native_american", "pacific_islander", "mena")
RaceAnswer = Literal["asian", "black", "hispanic", "white", "native_american", "pacific_islander", "mena", "prefer_not"]

# Cornell undergraduates (NCES College Navigator, fall 2024), percentages.
CORNELL = {
    "source": "Cornell undergraduates, fall 2024 (NCES College Navigator)",
    "gender": {"woman": 55, "man": 45},
    "race": {
        "asian": 27, "white": 31, "hispanic": 13, "black": 7, "two_or_more": 6,
        "international": 10, "unknown": 6,
    },
}

# Default estimate, made Dec 2026, before members could self-report: first names
# (gender-guesser) and surnames (US Census surname model), summed as totals.
# Deliberately stored only as club totals, never per person. Shown until enough
# members have answered themselves. Expected counts out of 45 active members.
# E-board can replace it with their own headcounts (PUT /estimate).
ESTIMATE_KEY = "demographics_estimate"
ESTIMATE = {
    "source": "Estimated from member names, Dec 2026 (45 active members)",
    "n": 45,
    "gender": {"woman": 16, "man": 20, "unknown": 9},
    "race": {
        "asian": 17.0, "white": 14.1, "hispanic": 1.7, "black": 1.4,
        "two_or_more": 0.6, "native_american": 0.2, "unknown": 10,
    },
}


class MyDemographics(BaseModel):
    gender: Gender | None = None
    race: list[RaceAnswer] = []
    is_international: bool | None = None

    @field_validator("race")
    @classmethod
    def clean_race(cls, v: list[str]) -> list[str]:
        v = list(dict.fromkeys(v))  # de-dupe, keep order
        return ["prefer_not"] if "prefer_not" in v else v


EstGender = Literal["woman", "man", "non_binary", "unknown"]
EstRace = Literal[
    "asian", "white", "hispanic", "black", "two_or_more", "international",
    "native_american", "pacific_islander", "mena", "unknown",
]


class EstimateIn(BaseModel):
    """Headcounts e-board types in themselves. Gender and race totals may differ."""
    gender: dict[EstGender, NonNegativeInt]
    race: dict[EstRace, NonNegativeInt]

    @model_validator(mode="after")
    def not_empty(self):
        if not any(self.gender.values()) and not any(self.race.values()):
            raise ValueError("Enter at least one number")
        return self


def race_bucket(race: list[str], is_international: bool | None) -> str:
    """One bucket per person, the way Cornell reports: international first, then
    Hispanic of any race, then two or more races, then the single race."""
    if is_international:
        return "international"
    picked = [r for r in race if r in RACES]
    if not picked:
        return "unknown"
    if "hispanic" in picked:
        return "hispanic"
    if len(picked) > 1:
        return "two_or_more"
    return picked[0]


def _suppress(counts: dict[str, int]) -> dict[str, int | None]:
    # None means "fewer than MIN_GROUP" (but more than zero).
    return {k: (v if v == 0 or v >= MIN_GROUP else None) for k, v in counts.items()}


@router.get("/me", response_model=MyDemographics)
async def get_mine(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    row = await db.get(MemberDemographics, user.id)
    if row is None:
        return MyDemographics()
    return MyDemographics(gender=row.gender, race=row.race or [], is_international=row.is_international)


@router.put("/me", response_model=MyDemographics)
async def set_mine(
    body: MyDemographics, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    if body.gender is None and not body.race and body.is_international is None:
        # Clearing every answer removes the row entirely.
        await db.execute(delete(MemberDemographics).where(MemberDemographics.user_id == user.id))
    else:
        row = await db.get(MemberDemographics, user.id)
        if row is None:
            row = MemberDemographics(user_id=user.id)
            db.add(row)
        row.gender, row.race, row.is_international = body.gender, body.race, body.is_international
    await db.commit()
    return body


@router.get("/summary")
async def summary(
    _: User = Depends(require_role(UserRole.eboard)), db: AsyncSession = Depends(get_db)
):
    active_ids = select(Membership.user_id).where(Membership.is_active.is_(True))
    active = await db.scalar(select(func.count()).select_from(active_ids.subquery())) or 0
    saved = await db.get(SiteSetting, ESTIMATE_KEY)
    rows = (
        await db.execute(select(MemberDemographics).where(MemberDemographics.user_id.in_(active_ids)))
    ).scalars().all()

    gender = Counter({"woman": 0, "man": 0, "non_binary": 0, "self_describe": 0, "prefer_not": 0})
    race = Counter(dict.fromkeys((*RACES, "two_or_more", "international", "unknown"), 0))
    for r in rows:
        if r.gender:
            gender[r.gender] += 1
        race[race_bucket(r.race or [], r.is_international)] += 1

    return {
        "active_members": active,
        "responded": len(rows),
        "min_group": MIN_GROUP,
        "gender": _suppress(dict(gender)),
        "race": _suppress(dict(race)),
        "cornell": CORNELL,
        "estimate": saved.value if saved else ESTIMATE,
    }


@router.put("/estimate")
async def set_estimate(
    body: EstimateIn,
    user: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    value = {
        "source": f"Entered by {user.name}, {now:%b} {now.day}, {now.year}",
        "manual": True,
        "n": sum(body.gender.values()),
        "gender": body.gender,
        "race": body.race,
    }
    row = await db.get(SiteSetting, ESTIMATE_KEY)
    if row is None:
        db.add(SiteSetting(key=ESTIMATE_KEY, value=value))
    else:
        row.value = value
    await db.commit()
    return value
