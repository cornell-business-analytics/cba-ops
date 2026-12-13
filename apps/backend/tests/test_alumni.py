"""Graduating members into the alumni database, the stay-in-touch email, and the public form."""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles

import app.modules.ops.alumni as alumni_ops
import app.modules.ops.recruitment as recruitment_module
import app.services.alumni_email as alumni_email
from app.core.middleware import limiter
from app.db.base import Base
from app.models.alumni import Alumnus, AlumnusJob
from app.models.membership import Membership, ProfileEditRequest
from app.models.user import User, UserRole


@compiles(JSONB, "sqlite")
def _jsonb_on_sqlite(_type, _compiler, **_kw):
    return "JSON"


class FakeGmail:
    sent: list[dict] = []
    status = 200

    def __init__(self, *a, **kw):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, url, headers=None, json=None):
        FakeGmail.sent.append(json)
        return SimpleNamespace(status_code=FakeGmail.status, text="boom")


@pytest_asyncio.fixture
async def ctx(db_session, _role_clients, monkeypatch):
    await db_session.run_sync(
        lambda s: Base.metadata.create_all(
            s.connection(),
            tables=[Membership.__table__, ProfileEditRequest.__table__, Alumnus.__table__, AlumnusJob.__table__],
        )
    )
    monkeypatch.setattr(limiter, "enabled", False)

    async def no_revalidate(_uid):
        return None

    monkeypatch.setattr(alumni_ops, "_revalidate_member", no_revalidate)

    async def fake_token(_db):
        return SimpleNamespace(access_token="t")

    monkeypatch.setattr(recruitment_module, "get_shared_gmail_token", fake_token)
    monkeypatch.setattr(alumni_email.httpx, "AsyncClient", FakeGmail)
    FakeGmail.sent = []
    FakeGmail.status = 200

    senior = User(
        id=uuid.uuid4(), email="abc123@cornell.edu", name="Alex Senior",
        google_sub="sub-senior", role=UserRole.director, is_active=True,
    )
    db_session.add(senior)
    m = Membership(
        id=uuid.uuid4(), user_id=senior.id, grad_year="2026", role_title="Director of Analytics",
        major="ORIE", headshot_url="https://x.r2.dev/uploads/a.jpg",
    )
    old = Membership(id=uuid.uuid4(), user_id=senior.id, grad_year="2026", role_title="Analyst")
    db_session.add_all([m, old])
    await db_session.commit()
    eboard_ac, member_ac = _role_clients
    return {"m": m, "old": old, "senior": senior, "eboard": eboard_ac, "member": member_ac, "db": db_session}


def _token_from_sent() -> str:
    import base64
    import re

    raw = base64.urlsafe_b64decode(FakeGmail.sent[-1]["raw"]).decode("utf-8", "replace")
    raw = raw.replace("=\n", "").replace("=3D", "=")
    return re.search(r"stay-in-touch\?token=([A-Za-z0-9_\-]+)", raw).group(1)


async def test_graduate_moves_member_and_emails_cornell_address(ctx):
    r = await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)]})
    assert r.status_code == 201, r.text
    [alum] = r.json()
    assert alum["name"] == "Alex Senior"
    assert alum["cornell_email"] == "abc123@cornell.edu"
    assert alum["last_role_title"] == "Director of Analytics"
    assert alum["grad_year"] == "2026"
    assert alum["invite_sent_at"] and alum["invite_error"] is None

    db = ctx["db"]
    await db.refresh(ctx["m"]); await db.refresh(ctx["old"]); await db.refresh(ctx["senior"])
    assert ctx["m"].is_active is False and ctx["old"].is_active is False
    assert ctx["senior"].is_active is False  # no more ops-tool login

    import base64
    raw = base64.urlsafe_b64decode(FakeGmail.sent[0]["raw"]).decode("utf-8", "replace")
    assert "To: abc123@cornell.edu" in raw
    assert "/alumni/stay-in-touch?token=" in raw

    # Graduating the same person twice is a no-op.
    again = await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["old"].id)]})
    assert again.json() == []
    assert len((await db.execute(select(Alumnus))).scalars().all()) == 1


async def test_graduation_saved_even_if_email_fails(ctx):
    FakeGmail.status = 500
    r = await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)]})
    [alum] = r.json()
    assert alum["invite_sent_at"] is None
    assert "HTTP 500" in alum["invite_error"]

    FakeGmail.status = 200
    r = await ctx["eboard"].post(f"/ops/v1/alumni/{alum['id']}/resend")
    assert r.json()["invite_sent_at"] and r.json()["invite_error"] is None


async def test_without_email_option(ctx):
    r = await ctx["eboard"].post(
        "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
    )
    assert r.json()[0]["invite_sent_at"] is None
    assert FakeGmail.sent == []


async def test_only_eboard_graduates_and_directors_can_view(ctx):
    body = {"membership_ids": [str(ctx["m"].id)]}
    for who in ("member", "pm", "director"):
        r = await ctx["member"].post("/ops/v1/alumni/graduate", json=body, headers={"X-Test-User": who})
        assert r.status_code == 403, who
    assert (await ctx["member"].get("/ops/v1/alumni")).status_code == 403
    assert (await ctx["member"].get("/ops/v1/alumni", headers={"X-Test-User": "pm"})).status_code == 403
    assert (await ctx["member"].get("/ops/v1/alumni", headers={"X-Test-User": "director"})).status_code == 200


async def test_alum_fills_in_personal_email_from_link(ctx):
    await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)]})
    token = _token_from_sent()

    view = await ctx["member"].get("/web/v1/alumni/stay-in-touch", params={"token": token})
    assert view.status_code == 200
    assert view.json()["first_name"] == "Alex"

    bad = await ctx["member"].post(
        "/web/v1/alumni/stay-in-touch", json={"token": token, "personal_email": "abc123@cornell.edu"}
    )
    assert bad.status_code == 422

    ok = await ctx["member"].post(
        "/web/v1/alumni/stay-in-touch",
        json={"token": token, "personal_email": " Alex@Gmail.com ", "current_company": "Jane Street",
              "location": "New York", "linkedin_url": "linkedin.com/in/alex"},
    )
    assert ok.status_code == 200, ok.text

    [alum] = (await ctx["eboard"].get("/ops/v1/alumni")).json()
    assert alum["personal_email"] == "alex@gmail.com"
    assert alum["current_company"] == "Jane Street"
    assert alum["linkedin_url"] == "https://linkedin.com/in/alex"
    assert alum["responded_at"]


async def test_bad_resent_or_expired_links_are_rejected(ctx):
    await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)]})
    first = _token_from_sent()
    assert (await ctx["member"].get("/web/v1/alumni/stay-in-touch", params={"token": "x" * 40})).status_code == 404

    [alum] = (await ctx["eboard"].get("/ops/v1/alumni")).json()
    await ctx["eboard"].post(f"/ops/v1/alumni/{alum['id']}/resend")
    second = _token_from_sent()
    assert (await ctx["member"].get("/web/v1/alumni/stay-in-touch", params={"token": first})).status_code == 404

    row = (await ctx["db"].execute(select(Alumnus))).scalar_one()
    row.invite_expires_at = datetime.now(timezone.utc) - timedelta(days=1)
    await ctx["db"].commit()
    assert (await ctx["member"].get("/web/v1/alumni/stay-in-touch", params={"token": second})).status_code == 404


async def test_restore_undoes_graduation(ctx):
    [alum] = (
        await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)]})
    ).json()
    r = await ctx["eboard"].post(f"/ops/v1/alumni/{alum['id']}/restore")
    assert r.status_code == 204
    db = ctx["db"]
    await db.refresh(ctx["m"]); await db.refresh(ctx["senior"])
    assert ctx["m"].is_active is True and ctx["senior"].is_active is True
    assert (await db.execute(select(Alumnus))).scalars().all() == []


async def test_eboard_edits_alumnus(ctx):
    [alum] = (
        await ctx["eboard"].post(
            "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
        )
    ).json()
    r = await ctx["eboard"].patch(
        f"/ops/v1/alumni/{alum['id']}", json={"personal_email": "a@b.co", "notes": " Met at career fair "}
    )
    assert r.status_code == 200
    assert r.json()["personal_email"] == "a@b.co" and r.json()["notes"] == "Met at career fair"
    bad = await ctx["eboard"].patch(f"/ops/v1/alumni/{alum['id']}", json={"personal_email": "nope"})
    assert bad.status_code == 422


async def test_unknown_membership_is_404(ctx):
    r = await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(uuid.uuid4())]})
    assert r.status_code == 404


async def test_job_changes_build_a_history(ctx):
    [alum] = (
        await ctx["eboard"].post(
            "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
        )
    ).json()
    url = f"/ops/v1/alumni/{alum['id']}"
    r = await ctx["eboard"].patch(url, json={"current_company": "McKinsey", "current_title": "Analyst"})
    assert r.json()["work_updated_at"] and r.json()["past_jobs"] == []
    assert r.json()["linkedin_checked_at"]

    # Editing something else doesn't touch work history.
    r = await ctx["eboard"].patch(url, json={"notes": "hi"})
    assert r.json()["past_jobs"] == []

    r = await ctx["eboard"].patch(url, json={"current_company": "Stripe", "current_title": "Data Scientist"})
    body = r.json()
    assert body["current_company"] == "Stripe"
    assert [(j["company"], j["title"]) for j in body["past_jobs"]] == [("McKinsey", "Analyst")]

    listed = (await ctx["member"].get("/ops/v1/alumni", headers={"X-Test-User": "director"})).json()
    assert listed[0]["past_jobs"][0]["company"] == "McKinsey"


async def test_alum_form_job_change_is_tracked(ctx):
    await ctx["eboard"].post("/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)]})
    token = _token_from_sent()
    base = {"token": token, "personal_email": "alex@gmail.com"}
    await ctx["member"].post("/web/v1/alumni/stay-in-touch", json={**base, "current_company": "Jane Street"})
    await ctx["member"].post("/web/v1/alumni/stay-in-touch", json={**base, "current_company": "Citadel"})
    [alum] = (await ctx["eboard"].get("/ops/v1/alumni")).json()
    assert alum["current_company"] == "Citadel"
    assert [j["company"] for j in alum["past_jobs"]] == ["Jane Street"]


async def test_mark_linkedin_checked(ctx):
    [alum] = (
        await ctx["eboard"].post(
            "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
        )
    ).json()
    assert alum["linkedin_checked_at"] is None
    r = await ctx["member"].post(
        f"/ops/v1/alumni/{alum['id']}/linkedin-checked", headers={"X-Test-User": "director"}
    )
    assert r.status_code == 200 and r.json()["linkedin_checked_at"]
    r = await ctx["member"].post(f"/ops/v1/alumni/{alum['id']}/linkedin-checked")
    assert r.status_code == 403


# ---------------------------------------------------------------------------
# CSV import (Claude is faked; these test what we do with its answer)
# ---------------------------------------------------------------------------

from fastapi import HTTPException  # noqa: E402

import app.services.alumni_import as alumni_import  # noqa: E402
from app.schemas.alumni import AlumnusImportRow  # noqa: E402


@pytest_asyncio.fixture
async def fake_claude(monkeypatch):
    calls = []

    async def fake_parse(csv_text):
        calls.append(csv_text)
        return (
            [
                AlumnusImportRow(name="Jane  Smith", grad_year="2024", personal_email="Jane@Gmail.com",
                                 current_company="Stripe", linkedin_url="linkedin.com/in/jane"),
                AlumnusImportRow(name="Alex Senior", grad_year="2026"),
            ],
            ["Row 7 was skipped: no name."],
        )

    monkeypatch.setattr(alumni_import, "parse_alumni_csv", fake_parse)
    return calls


async def test_import_preview_flags_people_already_in_database(ctx, fake_claude):
    await ctx["eboard"].post(
        "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
    )
    r = await ctx["eboard"].post("/ops/v1/alumni/import/preview", json={"csv_text": "name,year\nJane Smith,2024"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert fake_claude == ["name,year\nJane Smith,2024"]
    assert body["warnings"] == ["Row 7 was skipped: no name."]
    jane, alex = body["rows"]
    assert jane["name"] == "Jane Smith" and jane["personal_email"] == "jane@gmail.com"
    assert jane["duplicate_of"] is None
    assert alex["duplicate_name"] == "Alex Senior"  # already graduated, same name + class
    assert (await ctx["db"].execute(select(Alumnus).where(Alumnus.name == "Jane Smith"))).first() is None


async def test_import_saves_rows_and_skips_duplicates(ctx):
    rows = [
        {"name": "Jane Smith", "grad_year": "2024", "personal_email": "jane@gmail.com", "current_company": "Stripe"},
        {"name": "Sam Lee", "cornell_email": "SL1@cornell.edu"},
    ]
    r = await ctx["eboard"].post("/ops/v1/alumni/import", json={"rows": rows})
    assert r.status_code == 201, r.text
    assert sorted(a["name"] for a in r.json()) == ["Jane Smith", "Sam Lee"]
    jane = next(a for a in r.json() if a["name"] == "Jane Smith")
    assert jane["user_id"] is None and jane["work_updated_at"]

    again = await ctx["eboard"].post("/ops/v1/alumni/import", json={"rows": rows + [{"name": "jane  smith", "grad_year": "2024"}]})
    assert again.json() == []
    assert len((await ctx["eboard"].get("/ops/v1/alumni")).json()) == 2


async def test_imported_alum_without_cornell_email_cannot_be_emailed(ctx):
    [alum] = (await ctx["eboard"].post("/ops/v1/alumni/import", json={"rows": [{"name": "No Email"}]})).json()
    r = await ctx["eboard"].post(f"/ops/v1/alumni/{alum['id']}/resend")
    assert "No Cornell email" in r.json()["invite_error"]
    assert FakeGmail.sent == []


async def test_only_eboard_imports(ctx, fake_claude):
    for who in ("member", "pm", "director"):
        h = {"X-Test-User": who}
        assert (await ctx["member"].post("/ops/v1/alumni/import/preview", json={"csv_text": "x"}, headers=h)).status_code == 403
        assert (await ctx["member"].post("/ops/v1/alumni/import", json={"rows": [{"name": "x"}]}, headers=h)).status_code == 403
    assert fake_claude == []


async def test_import_without_api_key_says_how_to_fix(ctx, monkeypatch):
    monkeypatch.setattr(alumni_import.settings, "ANTHROPIC_API_KEY", "")
    r = await ctx["eboard"].post("/ops/v1/alumni/import/preview", json={"csv_text": "name\nJane"})
    assert r.status_code == 503
    assert "ANTHROPIC_API_KEY" in r.json()["detail"]


async def test_claude_answer_is_validated(monkeypatch):
    """A malformed email from the model is blanked with a warning instead of failing the import."""
    monkeypatch.setattr(alumni_import.settings, "ANTHROPIC_API_KEY", "test")

    class Msg:
        stop_reason = "end_turn"
        content = [SimpleNamespace(type="text", text=__import__("json").dumps({
            "alumni": [
                {f: None for f in alumni_import._FIELDS} | {"name": "Ok Person", "grad_year": "2023"},
                {f: None for f in alumni_import._FIELDS} | {"name": "Bad Email", "personal_email": "nope"},
            ],
            "warnings": [],
        }))]

    class Stream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get_final_message(self):
            return Msg()

    seen = {}

    class FakeClient:
        def __init__(self, **kw):
            self.beta = SimpleNamespace(messages=SimpleNamespace(stream=self._stream))

        def _stream(self, **kw):
            seen.update(kw)
            return Stream()

    monkeypatch.setattr(alumni_import.anthropic, "AsyncAnthropic", FakeClient)
    rows, warnings = await alumni_import.parse_alumni_csv("csv")
    assert [r.name for r in rows] == ["Ok Person", "Bad Email"]
    assert rows[1].personal_email is None
    assert any("Bad Email" in w for w in warnings)
    assert seen["model"] == "claude-opus-5-5"
    assert seen["output_config"]["format"]["type"] == "json_schema"
    with pytest.raises(HTTPException):
        Msg.stop_reason = "max_tokens"
        await alumni_import.parse_alumni_csv("csv")


async def test_edit_industry_major_and_past_companies(ctx):
    [alum] = (
        await ctx["eboard"].post(
            "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
        )
    ).json()
    assert alum["major"] == "ORIE"  # carried over from their membership
    url = f"/ops/v1/alumni/{alum['id']}"
    r = await ctx["eboard"].patch(url, json={
        "current_industry": " Consulting ", "major": "Economics",
        "past_jobs": [{"company": "Goldman Sachs", "title": "Intern"}, {"company": " ", "title": None},
                      {"company": "Deloitte", "title": "Summer Analyst"}],
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["current_industry"] == "Consulting" and body["major"] == "Economics"
    assert [j["company"] for j in body["past_jobs"]] == ["Goldman Sachs", "Deloitte"]

    # Removing one keeps the other (and its date); order is preserved on reload.
    r = await ctx["eboard"].patch(url, json={"past_jobs": [{"company": "Deloitte", "title": "Summer Analyst"}]})
    assert [j["company"] for j in r.json()["past_jobs"]] == ["Deloitte"]
    listed = (await ctx["eboard"].get("/ops/v1/alumni")).json()
    assert [j["company"] for j in listed[0]["past_jobs"]] == ["Deloitte"]


async def test_import_keeps_industry_and_past_companies(ctx):
    rows = [{"name": "Kai Moss", "current_company": "Bain", "current_industry": "Consulting",
             "past_jobs": [{"company": "Uber", "title": "Data Intern"}, {"company": "IBM", "title": None}]}]
    [alum] = (await ctx["eboard"].post("/ops/v1/alumni/import", json={"rows": rows})).json()
    assert alum["current_industry"] == "Consulting"
    listed = (await ctx["eboard"].get("/ops/v1/alumni")).json()
    assert [j["company"] for j in listed[0]["past_jobs"]] == ["Uber", "IBM"]


async def test_mark_many_linkedin_checked(ctx):
    [alum] = (
        await ctx["eboard"].post(
            "/ops/v1/alumni/graduate", json={"membership_ids": [str(ctx["m"].id)], "send_email": False}
        )
    ).json()
    assert alum["linkedin_checked_at"] is None
    r = await ctx["eboard"].post("/ops/v1/alumni/linkedin-checked", json={"ids": [alum["id"], str(uuid.uuid4())]})
    assert r.status_code == 200, r.text
    assert r.json() == {"updated": 1}
    listed = (await ctx["eboard"].get("/ops/v1/alumni")).json()
    assert listed[0]["linkedin_checked_at"] is not None
