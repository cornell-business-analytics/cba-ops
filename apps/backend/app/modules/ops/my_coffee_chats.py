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
from app.models.user import User
from app.modules.ops.deps import get_current_user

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
    pairing_status: str
    sent_at: datetime | None
    evaluation: MyEvaluation | None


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


@router.get("", response_model=list[MyCoffeeChat])
async def list_my_coffee_chats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Applicants paired with me in active recruitment cycles, with my evaluation if I've written one."""
    membership_ids = await _my_membership_ids(db, current_user)
    if not membership_ids:
        return []
    rows = (
        await db.execute(
            select(CoffeeChatApplicant, RecruitmentCycle.name)
            .join(RecruitmentCycle, RecruitmentCycle.id == CoffeeChatApplicant.cycle_id)
            .where(
                CoffeeChatApplicant.paired_membership_id.in_(membership_ids),
                CoffeeChatApplicant.pairing_status.in_(ASSIGNED),
                CoffeeChatApplicant.is_deleted.is_(False),
                RecruitmentCycle.is_active.is_(True),
            )
        )
    ).all()
    if not rows:
        return []

    applicant_ids = [a.id for a, _ in rows]
    emails = {a.email.lower() for a, _ in rows}
    cycle_ids = {a.cycle_id for a, _ in rows}
    # My evaluations: written here, or submitted through the old Google Form
    # (matched by applicant email + my name, the way the form identified people).
    evals = (
        await db.execute(
            select(CoffeeChatEvaluation).where(
                CoffeeChatEvaluation.cycle_id.in_(cycle_ids),
                (
                    CoffeeChatEvaluation.applicant_id.in_(applicant_ids)
                    & CoffeeChatEvaluation.evaluator_membership_id.in_(membership_ids)
                )
                | (
                    (CoffeeChatEvaluation.source == "form")
                    & func.lower(CoffeeChatEvaluation.applicant_email).in_(emails)
                    & (func.lower(func.trim(CoffeeChatEvaluation.member_name)) == current_user.name.strip().lower())
                ),
            )
        )
    ).scalars().all()
    by_applicant = {e.applicant_id: e for e in evals if e.applicant_id}
    by_form = {(e.cycle_id, e.applicant_email.lower()): e for e in evals if e.source == "form"}

    out = []
    for a, cycle_name in rows:
        e = by_applicant.get(a.id) or by_form.get((a.cycle_id, a.email.lower()))
        out.append(
            MyCoffeeChat(
                applicant_id=a.id, name=a.name, email=a.email, major=a.major, grad_date=a.grad_date,
                fields_of_interest=a.fields_of_interest, cycle_id=a.cycle_id, cycle_name=cycle_name,
                pairing_status=a.pairing_status, sent_at=a.sent_at,
                evaluation=_to_eval(e) if e else None,
            )
        )
    # Still to do (oldest intro first), then done (most recently scored first).
    pending = sorted((c for c in out if c.evaluation is None), key=lambda c: (c.sent_at is None, c.sent_at or datetime.min))
    done = sorted((c for c in out if c.evaluation), key=lambda c: c.evaluation.updated_at, reverse=True)
    return pending + done


@router.put("/{applicant_id}/evaluation", response_model=MyEvaluation)
async def submit_evaluation(
    applicant_id: uuid.UUID,
    body: EvaluationSubmit,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Score a chat I was paired on. Submitting again updates my evaluation."""
    membership_ids = await _my_membership_ids(db, current_user)
    applicant = await db.get(CoffeeChatApplicant, applicant_id)
    if (
        applicant is None
        or applicant.is_deleted
        or applicant.paired_membership_id not in membership_ids
        or applicant.pairing_status not in ASSIGNED
    ):
        raise HTTPException(status_code=404, detail="That coffee chat isn't assigned to you.")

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
    await db.commit()
    await db.refresh(evaluation)
    return _to_eval(evaluation)
