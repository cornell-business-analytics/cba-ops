"""Public contact form (/web/v1/contact) and proxy-aware client IPs."""
import base64
import email
from types import SimpleNamespace

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.middleware import limiter
from app.db.base import Base
from app.db.session import get_db, get_write_db
from app.main import app
from app.models.contact import ContactMessage
from app.modules.web import contact as contact_module


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(lambda c: Base.metadata.create_all(c, tables=[ContactMessage.__table__]))
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as s:
        yield s
    await engine.dispose()


@pytest_asyncio.fixture
async def client(session, monkeypatch):
    async def override_db():
        yield session

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_write_db] = override_db
    monkeypatch.setattr(limiter, "enabled", False)  # no Redis in unit tests
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()


class FakeGmail:
    """Stands in for httpx.AsyncClient inside the contact module."""

    sent: list[dict] = []
    status_code = 200

    def __init__(self, *a, **kw):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, headers=None, json=None):
        FakeGmail.sent.append({"url": url, "headers": headers, "json": json})
        return SimpleNamespace(status_code=FakeGmail.status_code, text="boom")


@pytest.fixture
def gmail(monkeypatch):
    FakeGmail.sent = []
    FakeGmail.status_code = 200

    async def fake_token(db):
        return SimpleNamespace(access_token="fake-access-token")

    monkeypatch.setattr(contact_module, "get_shared_gmail_token", fake_token)
    monkeypatch.setattr(contact_module.httpx, "AsyncClient", FakeGmail)
    return FakeGmail


VALID = {"name": "Ada Lovelace", "email": "ada@example.com", "message": "We'd love to work with CBA."}


async def _rows(session):
    return (await session.execute(select(ContactMessage))).scalars().all()


@pytest.mark.asyncio
async def test_contact_saves_and_emails(client, session, gmail):
    resp = await client.post("/web/v1/contact", json=VALID)
    assert resp.status_code == 201
    rows = await _rows(session)
    assert len(rows) == 1 and rows[0].emailed_at is not None and rows[0].email_error is None

    assert len(gmail.sent) == 1
    raw = base64.urlsafe_b64decode(gmail.sent[0]["json"]["raw"])
    msg = email.message_from_bytes(raw)
    assert msg["To"] == "cornellbusinessanalytics@gmail.com"
    assert msg["Reply-To"] == "ada@example.com"
    assert msg.get_content_type() == "text/plain"
    assert "We'd love to work with CBA." in msg.get_payload(decode=True).decode()


@pytest.mark.asyncio
async def test_contact_kept_when_gmail_not_connected(client, session, monkeypatch):
    async def no_token(db):
        return None

    monkeypatch.setattr(contact_module, "get_shared_gmail_token", no_token)
    resp = await client.post("/web/v1/contact", json=VALID)
    assert resp.status_code == 201  # visitor still sees success; message is not lost
    rows = await _rows(session)
    assert len(rows) == 1 and rows[0].emailed_at is None and "not connected" in rows[0].email_error


@pytest.mark.asyncio
async def test_contact_kept_when_gmail_send_fails(client, session, gmail):
    gmail.status_code = 500
    resp = await client.post("/web/v1/contact", json=VALID)
    assert resp.status_code == 201
    rows = await _rows(session)
    assert rows[0].emailed_at is None and "HTTP 500" in rows[0].email_error


@pytest.mark.asyncio
async def test_contact_honeypot_is_silently_dropped(client, session, gmail):
    resp = await client.post("/web/v1/contact", json={**VALID, "website": "http://spam.example"})
    assert resp.status_code == 201
    assert await _rows(session) == [] and gmail.sent == []


@pytest.mark.asyncio
async def test_contact_header_injection_is_neutralised(client, session, gmail):
    evil = {**VALID, "name": "Eve\r\nBcc: victim@example.com"}
    resp = await client.post("/web/v1/contact", json=evil)
    assert resp.status_code == 201
    msg = email.message_from_bytes(base64.urlsafe_b64decode(gmail.sent[0]["json"]["raw"]))
    assert msg["Bcc"] is None
    assert "\n" not in msg["Subject"] and "\r" not in msg["Subject"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad",
    [
        {**VALID, "email": "not-an-email"},
        {**VALID, "name": "   "},
        {**VALID, "message": ""},
        {**VALID, "message": "x" * 5001},
        {"name": "A", "email": "a@b.co"},
    ],
)
async def test_contact_validation(client, session, gmail, bad):
    resp = await client.post("/web/v1/contact", json=bad)
    assert resp.status_code == 422
    assert await _rows(session) == []


# ---------------------------------------------------------------------------
# Proxy headers: rate limits must see the visitor, not Railway's proxy
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_client_ip_comes_from_trusted_proxy_header():
    seen = {}

    async def probe(scope, receive, send):
        seen["client"] = scope["client"]

    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

    from app.core.config import settings

    mw = ProxyHeadersMiddleware(probe, trusted_hosts=settings.TRUSTED_PROXY_IPS)
    scope = {
        "type": "http",
        "scheme": "http",
        "client": ("100.64.0.6", 20500),  # a Railway edge address
        "headers": [(b"x-forwarded-for", b"6.6.6.6, 203.0.113.9")],  # first entry spoofed
    }
    await mw(scope, None, None)
    assert seen["client"][0] == "203.0.113.9"


def test_proxy_middleware_is_installed():
    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

    assert any(m.cls is ProxyHeadersMiddleware for m in app.user_middleware)
