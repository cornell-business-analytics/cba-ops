"""My Coffee Chats: members score and comment on the applicants they were paired with.

Scores stay inside the ops tool. A member only ever sees their own chats and their
own evaluations; directors see everyone's on the cycle's Evaluations tab.
"""
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models.membership import Membership
from app.models.recruitment import CoffeeChatApplicant, CoffeeChatEvaluation, RecruitmentCycle
from app.models.user import User, UserRole
from app.modules.ops.deps import get_current_user, require_role

router = APIRouter(prefix="/my-coffee-chats", tags=["recruitment"])

# Chats in these states have been assigned to the member.
ASSIGNED = ("paired", "sent")
SCORE_MIN, SCORE_MAX = 1.0, 3.0


class MyEvaluation(BaseModel):
    score: float | None
    comments: str | None
    chat_date: str | None
    source: str
    updated_at: datetime


class MyCoffeeChat(BaseModel):
    applicant_id: uuid.UUID
    name: str
    email: str
    major: str | None
    grad_date: str | None
    fields_of_interest: str | None
    cycle_id: uuid.UUID
    cycle_name: str
    cycle_active: bool
    cycle_created_at: datetime
    pairing_status: str
    sent_at: datetime | None
    chat_outcome: str | None
    evaluation: MyEvaluation | None


class ChatOutcome(BaseModel):
    happened: bool


class EvaluationSubmit(BaseModel):
    score: float = Field(ge=SCORE_MIN, le=SCORE_MAX)
    comments: str = Field(min_length=1, max_length=5000)
    chat_date: str | None = Field(default=None, max_length=100)

    @field_validator("comments")
    @classmethod
    def _comments(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("please write a few words about the chat")
        return v

    @field_validator("score")
    @classmethod
    def _score(cls, v: float) -> float:
        return round(v, 2)


async def _my_membership_ids(db: AsyncSession, user: User) -> list[uuid.UUID]:
    return list((await db.execute(select(Membership.id).where(Membership.user_id == user.id))).scalars())


def _to_eval(e: CoffeeChatEvaluation) -> MyEvaluation:
    return MyEvaluation(
        score=e.score, comments=e.comments, chat_date=e.chat_date, source=e.source, updated_at=e.updated_at
    )


async def find_evaluations(
    db: AsyncSession, pairs: list[tuple[CoffeeChatApplicant, str]]
) -> dict[uuid.UUID, CoffeeChatEvaluation]:
    """For (applicant, paired member's name) pairs, the paired member's evaluation of
    each applicant if there is one: written in ops, or submitted through the old
    Google Form (matched by applicant email + member name, as the form identified people)."""
    if not pairs:
        return {}
    cycle_ids = {a.cycle_id for a, _ in pairs}
    ops = (
        await db.execute(
            select(CoffeeChatEvaluation).where(
                CoffeeChatEvaluation.cycle_id.in_(cycle_ids),
                CoffeeChatEvaluation.applicant_id.in_([a.id for a, _ in pairs]),
            )
        )
    ).scalars().all()
    form = (
        await db.execute(
            select(CoffeeChatEvaluation).where(
                CoffeeChatEvaluation.cycle_id.in_(cycle_ids),
                CoffeeChatEvaluation.source == "form",
                func.lower(CoffeeChatEvaluation.applicant_email).in_({a.email.lower() for a, _ in pairs}),
            )
        )
    ).scalars().all()
    by_ops = {(e.applicant_id, e.evaluator_membership_id): e for e in ops}
    by_form = {
        (e.cycle_id, e.applicant_email.lower(), (e.member_name or "").strip().lower()): e for e in form
    }
    found: dict[uuid.UUID, CoffeeChatEvaluation] = {}
    for a, member_name in pairs:
        e = by_ops.get((a.id, a.paired_membership_id)) or by_form.get(
            (a.cycle_id, a.email.lower(), (member_name or "").strip().lower())
        )
        if e:
            found[a.id] = e
    return found


@router.get("", response_model=list[MyCoffeeChat])
async def list_my_coffee_chats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Applicants paired with me in every recruitment cycle, with my evaluation if I've written one.
    Only active cycles can still be scored."""
    membership_ids = await _my_membership_ids(db, current_user)
    if not membership_ids:
        return []
    rows = (
        await db.execute(
            select(CoffeeChatApplicant, RecruitmentCycle)
            .join(RecruitmentCycle, RecruitmentCycle.id == CoffeeChatApplicant.cycle_id)
            .where(
                CoffeeChatApplicant.paired_membership_id.in_(membership_ids),
                CoffeeChatApplicant.pairing_status.in_(ASSIGNED),
                CoffeeChatApplicant.is_deleted.is_(False),
            )
        )
    ).all()
    if not rows:
        return []

    found = await find_evaluations(db, [(a, current_user.name) for a, _ in rows])

    out = []
    for a, cycle in rows:
        if a.chat_outcome == "cleared" and a.id not in found:
            continue  # eboard cleared it; nothing left to do
        e = found.get(a.id)
        out.append(
            MyCoffeeChat(
                applicant_id=a.id, name=a.name, email=a.email, major=a.major, grad_date=a.grad_date,
                fields_of_interest=a.fields_of_interest, cycle_id=a.cycle_id, cycle_name=cycle.name,
                cycle_active=cycle.is_active, cycle_created_at=cycle.created_at,
                pairing_status=a.pairing_status, sent_at=a.sent_at, chat_outcome=a.chat_outcome,
                evaluation=_to_eval(e) if e else None,
            )
        )
    # Still to do (oldest intro first), then done (most recently scored first),
    # then the ones that never happened or were never scored before their cycle closed.
    pending = sorted(
        (c for c in out if c.evaluation is None and c.chat_outcome is None and c.cycle_active),
        key=lambda c: (c.sent_at is None, c.sent_at.timestamp() if c.sent_at else 0),
    )
    done = sorted((c for c in out if c.evaluation), key=lambda c: c.evaluation.updated_at, reverse=True)
    skipped = [c for c in out if c.evaluation is None and (c.chat_outcome is not None or not c.cycle_active)]
    return pending + done + skipped


@router.put("/{applicant_id}/evaluation", response_model=MyEvaluation)
async def submit_evaluation(
    applicant_id: uuid.UUID,
    body: EvaluationSubmit,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Score a chat I was paired on. Submitting again updates my evaluation."""
    applicant = await _my_assigned(db, current_user, applicant_id)

    evaluation = (
        await db.execute(
            select(CoffeeChatEvaluation).where(
                CoffeeChatEvaluation.applicant_id == applicant.id,
                CoffeeChatEvaluation.evaluator_membership_id == applicant.paired_membership_id,
            )
        )
    ).scalar_one_or_none()
    if evaluation is None:
        evaluation = CoffeeChatEvaluation(
            id=uuid.uuid4(),
            cycle_id=applicant.cycle_id,
            row_key=f"ops:{applicant.id}:{applicant.paired_membership_id}",
            applicant_id=applicant.id,
            evaluator_membership_id=applicant.paired_membership_id,
            source="ops",
        )
        db.add(evaluation)
    evaluation.applicant_name = applicant.name[:200]
    evaluation.applicant_email = applicant.email.lower()[:200]
    evaluation.member_name = current_user.name[:200]
    evaluation.score = body.score
    evaluation.comments = body.comments
    evaluation.chat_date = (body.chat_date or "").strip() or None
    applicant.chat_outcome = None  # scored, so it did happen
    await db.commit()
    await db.refresh(evaluation)
    return _to_eval(evaluation)


async def _my_assigned(db: AsyncSession, user: User, applicant_id: uuid.UUID) -> CoffeeChatApplicant:
    membership_ids = await _my_membership_ids(db, user)
    applicant = await db.get(CoffeeChatApplicant, applicant_id)
    if (
        applicant is None
        or applicant.is_deleted
        or applicant.paired_membership_id not in membership_ids
        or applicant.pairing_status not in ASSIGNED
    ):
        raise HTTPException(status_code=404, detail="That coffee chat isn't assigned to you.")
    cycle = await db.get(RecruitmentCycle, applicant.cycle_id)
    if cycle is None or not cycle.is_active:
        raise HTTPException(status_code=409, detail="That recruitment cycle has closed.")
    return applicant


@router.put("/{applicant_id}/outcome", status_code=204)
async def set_outcome(
    applicant_id: uuid.UUID,
    body: ChatOutcome,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark a chat as never having happened (nothing to score), or undo that."""
    applicant = await _my_assigned(db, current_user, applicant_id)
    if not body.happened:
        found = await find_evaluations(db, [(applicant, current_user.name)])
        if applicant.id in found:
            raise HTTPException(status_code=409, detail="You've already scored this chat.")
    applicant.chat_outcome = None if body.happened else "no_chat"
    await db.commit()


class ClearPendingResult(BaseModel):
    chats: int
    members: int


@router.post("/cycles/{cycle_id}/clear-pending", response_model=ClearPendingResult)
async def clear_pending(
    cycle_id: uuid.UUID,
    dry_run: bool = False,
    _: User = Depends(require_role(UserRole.eboard)),
    db: AsyncSession = Depends(get_db),
):
    """Eboard: clear every chat in this cycle that's still waiting to be scored, so
    nobody has anything pending. Scored chats are untouched; applicants and their
    pairings stay. With dry_run, only reports how many would be cleared."""
    cycle = await db.get(RecruitmentCycle, cycle_id)
    if cycle is None:
        raise HTTPException(status_code=404, detail="Cycle not found")
    rows = (
        await db.execute(
            select(CoffeeChatApplicant, User.name)
            .join(Membership, Membership.id == CoffeeChatApplicant.paired_membership_id)
            .join(User, User.id == Membership.user_id)
            .where(
                CoffeeChatApplicant.cycle_id == cycle_id,
                CoffeeChatApplicant.pairing_status.in_(ASSIGNED),
                CoffeeChatApplicant.is_deleted.is_(False),
                CoffeeChatApplicant.chat_outcome.is_(None),
            )
        )
    ).all()
    found = await find_evaluations(db, [(a, name) for a, name in rows])
    pending = [a for a, _ in rows if a.id not in found]
    if not dry_run:
        for a in pending:
            a.chat_outcome = "cleared"
        await db.commit()
    return ClearPendingResult(chats=len(pending), members=len({a.paired_membership_id for a in pending}))
