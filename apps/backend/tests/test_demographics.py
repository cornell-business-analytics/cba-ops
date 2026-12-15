"""Diversity answers: members see only their own; e-board sees suppressed totals only."""
import uuid

from app.db.base import Base
from app.main import app
from app.models.demographics import MemberDemographics
from app.models.membership import Membership
from app.models.setting import SiteSetting
from app.models.user import User, UserRole
from app.modules.ops.demographics import race_bucket
from app.modules.ops.deps import get_current_user


async def _setup(db_session, extra_active=0, answers=()):
    await db_session.run_sync(lambda s: Base.metadata.create_all(
        s.connection(), tables=[Membership.__table__, MemberDemographics.__table__, SiteSetting.__table__]))
    me = await app.dependency_overrides[get_current_user](x_test_user="member")
    eb = await app.dependency_overrides[get_current_user](x_test_user="eboard")
    db_session.add_all([me, eb])
    await db_session.flush()
    db_session.add(Membership(id=uuid.uuid4(), user_id=me.id, role_title="Analyst"))
    for i in range(extra_active):
        u = User(id=uuid.uuid4(), email=f"a{i}@cornell.edu", name=f"A {i}", google_sub=f"g{i}", role=UserRole.member)
        db_session.add(u)
        await db_session.flush()
        db_session.add(Membership(id=uuid.uuid4(), user_id=u.id, role_title="Analyst"))
        if i < len(answers):
            g, race, intl = answers[i]
            db_session.add(MemberDemographics(user_id=u.id, gender=g, race=race, is_international=intl))
    await db_session.commit()
    return me


async def test_member_sets_reads_and_clears_own_answers(db_session, member_client):
    await _setup(db_session)
    assert (await member_client.get("/ops/v1/demographics/me")).json() == {
        "gender": None, "race": [], "is_international": None}
    r = await member_client.put("/ops/v1/demographics/me",
                                json={"gender": "woman", "race": ["asian", "white", "asian"], "is_international": False})
    assert r.status_code == 200
    assert (await member_client.get("/ops/v1/demographics/me")).json() == {
        "gender": "woman", "race": ["asian", "white"], "is_international": False}
    await member_client.put("/ops/v1/demographics/me", json={"gender": None, "race": [], "is_international": None})
    assert (await db_session.get(MemberDemographics, (await _me(member_client)))) is None


async def _me(client):
    return uuid.UUID((await client.get("/ops/v1/users/me")).json()["id"])


async def test_invalid_answers_rejected(db_session, member_client):
    await _setup(db_session)
    assert (await member_client.put("/ops/v1/demographics/me", json={"gender": "robot"})).status_code == 422
    assert (await member_client.put("/ops/v1/demographics/me", json={"race": ["martian"]})).status_code == 422


async def test_prefer_not_overrides_other_races(db_session, member_client):
    await _setup(db_session)
    r = await member_client.put("/ops/v1/demographics/me", json={"race": ["asian", "prefer_not"]})
    assert r.json()["race"] == ["prefer_not"]


async def test_summary_is_eboard_only(db_session, member_client, eboard_client):
    await _setup(db_session)
    assert (await member_client.get("/ops/v1/demographics/summary")).status_code == 403
    for role in ("pm", "director"):
        r = await member_client.get("/ops/v1/demographics/summary", headers={"X-Test-User": role})
        assert r.status_code == 403
    assert (await eboard_client.get("/ops/v1/demographics/summary")).status_code == 200


async def test_summary_counts_and_hides_small_groups(db_session, eboard_client):
    answers = [("woman", ["asian"], False)] * 3 + [("man", ["white"], False)] * 2 + [("man", ["black"], True)]
    await _setup(db_session, extra_active=8, answers=answers)
    s = (await eboard_client.get("/ops/v1/demographics/summary")).json()
    assert s["active_members"] == 9 and s["responded"] == 6
    assert s["gender"]["woman"] == 3 and s["gender"]["man"] == 3
    assert s["race"]["asian"] == 3
    assert s["race"]["white"] is None          # 2 people: hidden
    assert s["race"]["international"] is None  # 1 person: hidden
    assert s["race"]["black"] == 0             # zero is safe to show
    assert "estimate" in s and "cornell" in s
    # No individual data anywhere in the response.
    assert "user_id" not in str(s) and "@cornell.edu" not in str(s)


def test_race_buckets_follow_cornell_rules():
    assert race_bucket(["asian"], True) == "international"
    assert race_bucket(["white", "hispanic"], False) == "hispanic"
    assert race_bucket(["asian", "white"], None) == "two_or_more"
    assert race_bucket(["black"], None) == "black"
    assert race_bucket(["prefer_not"], None) == "unknown"
    assert race_bucket([], None) == "unknown"


async def test_eboard_can_enter_their_own_estimate(db_session, member_client, eboard_client):
    await _setup(db_session)
    body = {"gender": {"woman": 20, "man": 25}, "race": {"asian": 15, "white": 18, "black": 4, "hispanic": 5}}
    assert (await member_client.put("/ops/v1/demographics/estimate", json=body)).status_code == 403
    before = (await eboard_client.get("/ops/v1/demographics/summary")).json()["estimate"]
    assert before["source"].startswith("Estimated from member names")
    r = await eboard_client.put("/ops/v1/demographics/estimate", json=body)
    assert r.status_code == 200
    est = (await eboard_client.get("/ops/v1/demographics/summary")).json()["estimate"]
    assert est["gender"] == {"woman": 20, "man": 25} and est["race"]["black"] == 4
    assert est["n"] == 45 and est["source"].startswith("Entered by")
    # Bad input: negative, unknown group, or nothing at all.
    for bad in ({"gender": {"woman": -1}, "race": {}}, {"gender": {"robot": 3}, "race": {}},
                {"gender": {"woman": 0}, "race": {}}):
        assert (await eboard_client.put("/ops/v1/demographics/estimate", json=bad)).status_code == 422
