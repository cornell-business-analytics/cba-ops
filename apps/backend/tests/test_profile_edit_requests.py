"""Profile edit requests collapse to one pending request per member."""
import uuid

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.compiler import compiles

from app.db.base import Base
from app.models.membership import Membership, ProfileEditRequest
from app.modules.ops import members as members_module


@compiles(JSONB, "sqlite")
def _jsonb_on_sqlite(_type, _compiler, **_kw):  # unit tests run on SQLite
    return "JSON"


async def _member(_role_clients):
    from app.main import app
    from app.modules.ops.deps import get_current_user

    return await app.dependency_overrides[get_current_user](x_test_user="member")


@pytest_asyncio.fixture
async def ctx(db_session, _role_clients, monkeypatch):
    async def _no_revalidate(_user_id):
        return None

    monkeypatch.setattr(members_module, "_revalidate_member", _no_revalidate)
    await db_session.run_sync(
        lambda s: Base.metadata.create_all(
            s.connection(), tables=[Membership.__table__, ProfileEditRequest.__table__]
        )
    )
    user = await _member(_role_clients)
    db_session.add(user)
    m = Membership(id=uuid.uuid4(), user_id=user.id, bio="old bio", major="Econ")
    db_session.add(m)
    await db_session.commit()
    eboard_ac, member_ac = _role_clients
    return {"m": m, "member": member_ac, "eboard": eboard_ac}


async def test_second_submit_merges_into_pending(ctx, db_session):
    url = f"/ops/v1/members/{ctx['m'].id}/edit-requests"
    r1 = await ctx["member"].post(url, json={"changes": {"bio": "first", "major": "CS"}})
    r2 = await ctx["member"].post(url, json={"changes": {"bio": "second", "hometown": "NYC"}})
    assert r1.status_code == r2.status_code == 201
    assert r1.json()["id"] == r2.json()["id"]
    body = r2.json()
    assert body["changes"] == {"bio": "second", "major": "CS", "hometown": "NYC"}
    assert body["submission_count"] == 2

    rows = (await db_session.execute(select(ProfileEditRequest))).scalars().all()
    assert len(rows) == 1


async def test_pending_list_shows_one_card(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/edit-requests"
    for bio in ("a", "b", "c"):
        await ctx["member"].post(url, json={"changes": {"bio": bio}})
    r = await ctx["eboard"].get("/ops/v1/edit-requests?pending_only=true")
    assert r.status_code == 200
    assert len(r.json()) == 1
    assert r.json()[0]["changes"] == {"bio": "c"}
    assert r.json()[0]["submission_count"] == 3


async def test_approve_applies_latest_values(ctx, db_session):
    url = f"/ops/v1/members/{ctx['m'].id}/edit-requests"
    await ctx["member"].post(url, json={"changes": {"bio": "draft", "major": "CS"}})
    req = (await ctx["member"].post(url, json={"changes": {"bio": "final"}})).json()

    r = await ctx["eboard"].patch(f"/ops/v1/edit-requests/{req['id']}/review", json={"status": "approved"})
    assert r.status_code == 200
    await db_session.refresh(ctx["m"])
    assert ctx["m"].bio == "final"
    assert ctx["m"].major == "CS"


async def test_new_submit_after_review_opens_fresh_request(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/edit-requests"
    first = (await ctx["member"].post(url, json={"changes": {"bio": "x"}})).json()
    await ctx["eboard"].patch(f"/ops/v1/edit-requests/{first['id']}/review", json={"status": "rejected"})

    second = (await ctx["member"].post(url, json={"changes": {"bio": "y"}})).json()
    assert second["id"] != first["id"]
    assert second["changes"] == {"bio": "y"}
    assert second["submission_count"] == 1


async def test_db_rejects_second_pending_row(ctx, db_session):
    db_session.add(ProfileEditRequest(membership_id=ctx["m"].id, changes={"bio": "a"}))
    await db_session.commit()
    db_session.add(ProfileEditRequest(membership_id=ctx["m"].id, changes={"bio": "b"}))
    with pytest.raises(IntegrityError):
        await db_session.commit()
    await db_session.rollback()


async def test_empty_and_invalid_changes_rejected(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/edit-requests"
    assert (await ctx["member"].post(url, json={"changes": {}})).status_code == 400
    assert (await ctx["member"].post(url, json={"changes": {"role_title": "CEO"}})).status_code == 400


async def test_review_rejects_unknown_status(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/edit-requests"
    req = (await ctx["member"].post(url, json={"changes": {"bio": "x"}})).json()
    r = await ctx["eboard"].patch(f"/ops/v1/edit-requests/{req['id']}/review", json={"status": "maybe"})
    assert r.status_code == 400
