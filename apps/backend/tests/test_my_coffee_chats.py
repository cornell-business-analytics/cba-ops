"""Members score their own coffee chats in the ops tool; nobody else's."""
import uuid
from datetime import UTC, datetime

import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles

from app.db.base import Base
from app.main import app
from app.models.membership import Membership, ProfileEditRequest
from app.models.recruitment import (
    CoffeeChatApplicant,
    CoffeeChatEvaluation,
    CycleParticipant,
    RecruitmentCycle,
)
from app.models.user import User, UserRole
from app.modules.ops.deps import get_current_user


@compiles(JSONB, "sqlite")
def _jsonb_on_sqlite(_type, _compiler, **_kw):
    return "JSON"


@pytest_asyncio.fixture
async def ctx(db_session, _role_clients):
    await db_session.run_sync(
        lambda s: Base.metadata.create_all(
            s.connection(),
            tables=[
                Membership.__table__, ProfileEditRequest.__table__, RecruitmentCycle.__table__,
                CoffeeChatApplicant.__table__, CoffeeChatEvaluation.__table__, CycleParticipant.__table__,
            ],
        )
    )
    me = await app.dependency_overrides[get_current_user](x_test_user="member")
    other = User(id=uuid.uuid4(), email="o@cornell.edu", name="Other Person", google_sub="o", role=UserRole.member)
    db_session.add_all([me, other])
    my_m = Membership(id=uuid.uuid4(), user_id=me.id)
    other_m = Membership(id=uuid.uuid4(), user_id=other.id)
    cycle = RecruitmentCycle(id=uuid.uuid4(), name="Spring 2027", is_active=True, column_mapping={})
    old_cycle = RecruitmentCycle(id=uuid.uuid4(), name="Fall 2025", is_active=False, column_mapping={})
    db_session.add_all([my_m, other_m, cycle, old_cycle])
    now = datetime.now(UTC)

    def applicant(name, m, status="sent", c=cycle):
        return CoffeeChatApplicant(
            id=uuid.uuid4(), cycle_id=c.id, name=name, email=f"{name.split()[0].lower()}@cornell.edu",
            netid=name[:3], paired_membership_id=m.id, pairing_status=status, sent_at=now,
        )

    mine = applicant("Ava Applicant", my_m)
    mine2 = applicant("Ben Applicant", my_m, status="paired")
    theirs = applicant("Cal Applicant", other_m)
    unpaired = applicant("Dee Applicant", my_m, status="unpaired")
    old = applicant("Eve Applicant", my_m, c=old_cycle)
    db_session.add_all([mine, mine2, theirs, unpaired, old])
    await db_session.commit()
    eboard_ac, member_ac = _role_clients
    return {"me": me, "mine": mine, "mine2": mine2, "theirs": theirs, "cycle": cycle,
            "member": member_ac, "eboard": eboard_ac, "db": db_session}


async def test_lists_only_my_assigned_chats_in_every_cycle(ctx):
    r = await ctx["member"].get("/ops/v1/my-coffee-chats")
    assert r.status_code == 200
    chats = {c["name"]: c for c in r.json()}
    assert sorted(chats) == ["Ava Applicant", "Ben Applicant", "Eve Applicant"]
    assert all(c["evaluation"] is None for c in r.json())
    assert chats["Ava Applicant"]["cycle_name"] == "Spring 2027" and chats["Ava Applicant"]["cycle_active"]
    assert chats["Eve Applicant"]["cycle_name"] == "Fall 2025" and not chats["Eve Applicant"]["cycle_active"]


async def test_closed_cycles_are_read_only(ctx):
    eve = (await ctx["member"].get("/ops/v1/my-coffee-chats")).json()
    eve = next(c for c in eve if c["name"] == "Eve Applicant")
    r = await ctx["member"].put(f"/ops/v1/my-coffee-chats/{eve['applicant_id']}/evaluation", json={"score": 2, "comments": "x"})
    assert r.status_code == 409
    r = await ctx["member"].put(f"/ops/v1/my-coffee-chats/{eve['applicant_id']}/outcome", json={"happened": False})
    assert r.status_code == 409


async def test_score_and_edit_my_chat(ctx):
    url = f"/ops/v1/my-coffee-chats/{ctx['mine'].id}/evaluation"
    r = await ctx["member"].put(url, json={"score": 2.5, "comments": "  Great questions, very prepared. ", "chat_date": "Feb 3"})
    assert r.status_code == 200, r.text
    assert r.json()["score"] == 2.5 and r.json()["comments"] == "Great questions, very prepared."
    assert r.json()["source"] == "ops"

    r = await ctx["member"].put(url, json={"score": 3, "comments": "Changed my mind, excellent."})
    assert r.json()["score"] == 3
    rows = (await ctx["db"].execute(select(CoffeeChatEvaluation))).scalars().all()
    assert len(rows) == 1
    assert rows[0].member_name == ctx["me"].name and rows[0].applicant_email == "ava@cornell.edu"

    listed = (await ctx["member"].get("/ops/v1/my-coffee-chats")).json()
    assert listed[0]["name"] == "Ben Applicant"  # still to do comes first
    assert listed[1]["evaluation"]["score"] == 3

    # Directors see it alongside form evaluations, marked as written in ops.
    evals = (await ctx["eboard"].get(f"/ops/v1/recruitment/cycles/{ctx['cycle'].id}/evaluations")).json()
    assert [(e["applicant_name"], e["score"], e["source"]) for e in evals] == [("Ava Applicant", 3.0, "ops")]


async def test_cannot_score_someone_elses_chat(ctx):
    r = await ctx["member"].put(
        f"/ops/v1/my-coffee-chats/{ctx['theirs'].id}/evaluation", json={"score": 1, "comments": "x"}
    )
    assert r.status_code == 404


async def test_score_must_be_1_to_3_with_comments(ctx):
    url = f"/ops/v1/my-coffee-chats/{ctx['mine'].id}/evaluation"
    for body in ({"score": 0.5, "comments": "x"}, {"score": 3.5, "comments": "x"}, {"score": 2, "comments": "   "}):
        assert (await ctx["member"].put(url, json=body)).status_code == 422, body


async def test_form_submission_counts_as_done(ctx):
    ctx["db"].add(CoffeeChatEvaluation(
        cycle_id=ctx["cycle"].id, row_key="k", applicant_name="Ava Applicant",
        applicant_email="AVA@cornell.edu", member_name=ctx["me"].name.upper(), score=2.0, comments="via form",
    ))
    await ctx["db"].commit()
    listed = {c["name"]: c for c in (await ctx["member"].get("/ops/v1/my-coffee-chats")).json()}
    assert listed["Ava Applicant"]["evaluation"]["source"] == "form"
    assert listed["Ben Applicant"]["evaluation"] is None


async def test_members_cannot_list_everyones_evaluations(ctx):
    r = await ctx["member"].get(f"/ops/v1/recruitment/cycles/{ctx['cycle'].id}/evaluations")
    assert r.status_code == 403


async def test_mark_chat_as_never_happened_and_undo(ctx):
    url = f"/ops/v1/my-coffee-chats/{ctx['mine'].id}/outcome"
    r = await ctx["member"].put(url, json={"happened": False})
    assert r.status_code == 204, r.text
    chats = (await ctx["member"].get("/ops/v1/my-coffee-chats")).json()
    # Still listed (so it can be undone), but last and not pending.
    chats = [c for c in chats if c["cycle_active"]]
    assert [c["name"] for c in chats] == ["Ben Applicant", "Ava Applicant"]
    assert chats[-1]["chat_outcome"] == "no_chat"

    await ctx["member"].put(url, json={"happened": True})
    chats = (await ctx["member"].get("/ops/v1/my-coffee-chats")).json()
    assert all(c["chat_outcome"] is None for c in chats)

    # Scoring it also clears the flag; scored chats can't be marked "didn't happen".
    await ctx["member"].put(url, json={"happened": False})
    await ctx["member"].put(f"/ops/v1/my-coffee-chats/{ctx['mine'].id}/evaluation", json={"score": 2, "comments": "ok"})
    await ctx["db"].refresh(ctx["mine"])
    assert ctx["mine"].chat_outcome is None
    assert (await ctx["member"].put(url, json={"happened": False})).status_code == 409

    # Not mine.
    r = await ctx["member"].put(f"/ops/v1/my-coffee-chats/{ctx['theirs'].id}/outcome", json={"happened": False})
    assert r.status_code == 404


async def test_eboard_clears_pending_chats(ctx):
    # Ava is scored; Ben and Cal are still pending.
    await ctx["member"].put(f"/ops/v1/my-coffee-chats/{ctx['mine'].id}/evaluation", json={"score": 2, "comments": "ok"})
    url = f"/ops/v1/my-coffee-chats/cycles/{ctx['cycle'].id}/clear-pending"

    assert (await ctx["member"].post(url)).status_code == 403

    r = await ctx["eboard"].post(url + "?dry_run=true")
    assert r.json() == {"chats": 2, "members": 2}
    await ctx["db"].refresh(ctx["mine2"])
    assert ctx["mine2"].chat_outcome is None  # dry run changed nothing

    r = await ctx["eboard"].post(url)
    assert r.json() == {"chats": 2, "members": 2}
    chats = (await ctx["member"].get("/ops/v1/my-coffee-chats")).json()
    chats = [c for c in chats if c["cycle_active"]]
    assert [c["name"] for c in chats] == ["Ava Applicant"]  # only the scored one is left
    assert chats[0]["evaluation"]["score"] == 2

    # Nothing left to clear.
    assert (await ctx["eboard"].post(url)).json() == {"chats": 0, "members": 0}
