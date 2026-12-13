"""Eboard can mark members as abroad; nobody else can."""
import uuid

import pytest_asyncio
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles

from app.db.base import Base
from app.main import app
from app.models.membership import Membership, ProfileEditRequest
from app.modules.ops.deps import get_current_user


@compiles(JSONB, "sqlite")
def _jsonb_on_sqlite(_type, _compiler, **_kw):
    return "JSON"


@pytest_asyncio.fixture
async def ctx(db_session, _role_clients):
    await db_session.run_sync(
        lambda s: Base.metadata.create_all(
            s.connection(), tables=[Membership.__table__, ProfileEditRequest.__table__]
        )
    )
    member = await app.dependency_overrides[get_current_user](x_test_user="member")
    db_session.add(member)
    m = Membership(id=uuid.uuid4(), user_id=member.id)
    db_session.add(m)
    await db_session.commit()
    eboard_ac, member_ac = _role_clients
    return {"m": m, "eboard": eboard_ac, "member": member_ac}


async def test_eboard_marks_member_abroad(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/abroad"
    r = await ctx["eboard"].patch(url, json={"is_abroad": True, "abroad_location": "  London  "})
    assert r.status_code == 200
    assert r.json()["is_abroad"] is True
    assert r.json()["abroad_location"] == "London"

    listed = (await ctx["eboard"].get("/ops/v1/members")).json()
    assert listed[0]["is_abroad"] is True


async def test_coming_back_clears_location(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/abroad"
    await ctx["eboard"].patch(url, json={"is_abroad": True, "abroad_location": "Madrid"})
    r = await ctx["eboard"].patch(url, json={"is_abroad": False, "abroad_location": "Madrid"})
    assert r.json()["is_abroad"] is False
    assert r.json()["abroad_location"] is None


async def test_non_eboard_cannot_set_abroad(ctx):
    url = f"/ops/v1/members/{ctx['m'].id}/abroad"
    for who in ("member", "pm", "director"):
        r = await ctx["member"].patch(url, json={"is_abroad": True}, headers={"X-Test-User": who})
        assert r.status_code == 403, who


async def test_member_cannot_self_mark_via_edit_request(ctx):
    r = await ctx["member"].post(
        f"/ops/v1/members/{ctx['m'].id}/edit-requests", json={"changes": {"is_abroad": True}}
    )
    assert r.status_code == 400



async def test_public_team_page_puts_abroad_members_in_abroad_section(ctx, db_session):
    ctx["m"].website_role = "pm"
    await db_session.commit()

    before = (await ctx["eboard"].get("/web/v1/members")).json()
    assert [m["role"] for m in before] == ["pm"]

    await ctx["eboard"].patch(f"/ops/v1/members/{ctx['m'].id}/abroad", json={"is_abroad": True})
    during = (await ctx["eboard"].get("/web/v1/members")).json()
    assert [m["role"] for m in during] == ["abroad"]

    # Coming back restores their real position.
    await ctx["eboard"].patch(f"/ops/v1/members/{ctx['m'].id}/abroad", json={"is_abroad": False})
    after = (await ctx["eboard"].get("/web/v1/members")).json()
    assert [m["role"] for m in after] == ["pm"]
