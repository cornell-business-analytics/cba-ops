"""Every image link goes through the API proxy; applicant photos need a signed link."""
import time
from urllib.parse import parse_qs, urlparse

import pytest

from app.core.config import settings
from app.modules.web import router as web
from app.services import storage
from tests.test_asset_thumbnails import FakeR2, _get, _jpeg

API = "https://api.example"
RAW = "https://pub-abc.r2.dev"
CAND = "uploads/candidates/cyc1/photo.jpg"


@pytest.fixture(autouse=True)
def cfg(monkeypatch):
    monkeypatch.setattr(settings, "API_BASE_URL", API)
    monkeypatch.setattr(settings, "JWT_PRIVATE_KEY", "test-signing-key")


@pytest.fixture
def r2(monkeypatch):
    fake = FakeR2({CAND: (_jpeg(), "image/jpeg"), "uploads/m/a.jpg": (_jpeg(), "image/jpeg")})
    monkeypatch.setattr(settings, "R2_ACCESS_KEY_ID", "test")
    monkeypatch.setattr(web, "_r2", lambda: fake)
    return fake


def test_member_links_become_plain_proxy_links():
    assert storage.asset_url(f"{RAW}/uploads/m/a.jpg") == f"{API}/web/v1/assets/uploads/m/a.jpg"
    # Already-proxied and external links are left as they are.
    assert storage.asset_url(f"{API}/web/v1/assets/uploads/m/a.jpg") == f"{API}/web/v1/assets/uploads/m/a.jpg"
    assert storage.asset_url("https://example.com/x.png") == "https://example.com/x.png"
    assert storage.asset_url(None) is None


def test_applicant_links_are_signed_and_stable_for_the_day():
    url = storage.asset_url(f"{RAW}/{CAND}")
    q = parse_qs(urlparse(url).query)
    assert urlparse(url).path == f"/web/v1/assets/{CAND}"
    assert storage.verify_signature(CAND, q["exp"][0], q["sig"][0])
    assert int(q["exp"][0]) - time.time() > 86400  # at least a full day left
    assert storage.asset_url(f"{RAW}/{CAND}") == url  # same link all day: browser cache works


def test_bad_or_expired_signatures_fail():
    exp = storage._expiry()
    sig = storage._signature(CAND, exp)
    assert not storage.verify_signature(CAND, str(exp), "0" * 32)
    assert not storage.verify_signature("uploads/candidates/other.jpg", str(exp), sig)
    old = int(time.time()) - 10
    assert not storage.verify_signature(CAND, str(old), storage._signature(CAND, old))
    assert not storage.verify_signature(CAND, None, None)


async def test_proxy_refuses_unsigned_applicant_photos(r2):
    assert (await _get(f"/web/v1/assets/{CAND}")).status_code == 404
    assert (await _get(f"/web/v1/assets/{CAND}?w=128")).status_code == 404
    assert (await _get(f"/web/v1/assets/thumbs/w128/{CAND}.webp")).status_code == 404
    assert r2.gets == []  # never even touched storage


async def test_proxy_serves_signed_applicant_photos_privately(r2):
    path = storage.asset_url(f"{RAW}/{CAND}").removeprefix(API)
    r = await _get(path)
    assert r.status_code == 200
    assert r.headers["cache-control"].startswith("private")
    t = await _get(path + "&w=128")
    assert t.status_code == 200 and t.headers["content-type"] == "image/webp"
    assert t.headers["cache-control"].startswith("private")


async def test_member_photos_stay_public_and_immutable(r2):
    r = await _get("/web/v1/assets/uploads/m/a.jpg")
    assert r.status_code == 200 and "immutable" in r.headers["cache-control"]
