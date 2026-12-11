"""Security regressions for recruitment: Gmail OAuth state and candidate access."""
import base64
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import AsyncClient
from jose import jwt

from app.core import security
from app.core.config import settings
from app.models.user import User, UserRole


@pytest.fixture(autouse=True)
def rsa_keys(monkeypatch):
    """CI may run without JWT secrets; sign with a throwaway key pair."""
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    public_pem = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    ).decode()
    monkeypatch.setattr(settings, "JWT_PRIVATE_KEY", private_pem)
    monkeypatch.setattr(settings, "JWT_PUBLIC_KEY", public_pem)


# ---------------------------------------------------------------------------
# OAuth state helpers
# ---------------------------------------------------------------------------

def test_oauth_state_round_trip():
    state = security.create_oauth_state("abc", "gmail_oauth")
    assert security.verify_oauth_state(state, "gmail_oauth") == "abc"


def test_oauth_state_rejects_other_purpose():
    state = security.create_oauth_state("abc", "something_else")
    assert security.verify_oauth_state(state, "gmail_oauth") is None


def test_oauth_state_rejects_access_token():
    # A login access token is signed with the same key but must not double as a state.
    token = security.create_access_token("abc")
    assert security.verify_oauth_state(token, "gmail_oauth") is None


def test_oauth_state_rejects_expired():
    payload = {
        "sub": "abc",
        "type": "oauth_state",
        "purpose": "gmail_oauth",
        "exp": datetime.now(timezone.utc) - timedelta(minutes=1),
    }
    expired = jwt.encode(payload, settings.JWT_PRIVATE_KEY, algorithm=security.ALGORITHM)
    assert security.verify_oauth_state(expired, "gmail_oauth") is None


@pytest.mark.parametrize("state", ["", "garbage", base64.urlsafe_b64encode(b"not-a-jwt").decode()])
def test_oauth_state_rejects_junk(state):
    assert security.verify_oauth_state(state, "gmail_oauth") is None


# ---------------------------------------------------------------------------
# Gmail callback
# ---------------------------------------------------------------------------

CALLBACK = "/ops/v1/recruitment/gmail-callback"


@pytest.mark.asyncio
async def test_gmail_callback_rejects_legacy_unsigned_state(member_client: AsyncClient):
    # The old format: base64(user_id). Anyone who knew a user id could forge it.
    forged = base64.urlsafe_b64encode(str(uuid.uuid4()).encode()).decode()
    resp = await member_client.get(CALLBACK, params={"code": "x", "state": forged})
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_gmail_callback_rejects_missing_state(member_client: AsyncClient):
    resp = await member_client.get(CALLBACK, params={"code": "x"})
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_gmail_callback_rejects_unknown_user(member_client: AsyncClient):
    state = security.create_oauth_state(str(uuid.uuid4()), "gmail_oauth")
    resp = await member_client.get(CALLBACK, params={"code": "x", "state": state})
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_gmail_callback_rejects_non_director(member_client: AsyncClient, db_session):
    member = User(
        id=uuid.uuid4(), email="m2@cornell.edu", name="M2", google_sub="m2",
        role=UserRole.member, is_active=True,
    )
    db_session.add(member)
    await db_session.commit()
    state = security.create_oauth_state(str(member.id), "gmail_oauth")
    resp = await member_client.get(CALLBACK, params={"code": "x", "state": state})
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# Candidate data access (contains demographics) — director and above only
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
@pytest.mark.parametrize("who", ["member", "pm"])
@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/ops/v1/candidates"),
        ("get", f"/ops/v1/candidates/{uuid.uuid4()}"),
        ("patch", f"/ops/v1/candidates/{uuid.uuid4()}/status"),
        ("get", f"/ops/v1/candidates/{uuid.uuid4()}/scores"),
        ("post", "/ops/v1/interview-scores"),
    ],
)
async def test_candidate_endpoints_forbidden_below_director(
    member_client: AsyncClient, who, method, path
):
    resp = await member_client.request(method, path, headers={"X-Test-User": who}, json={})
    assert resp.status_code == 403
