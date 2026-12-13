"""Asset proxy thumbnails: /web/v1/assets/{key}?w=N"""
import io

import pytest
from botocore.exceptions import ClientError
from httpx import ASGITransport, AsyncClient
from PIL import Image

from app.core.config import settings
from app.main import app
from app.modules.web import router as web


def _jpeg(w=2000, h=1500) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (30, 120, 60)).save(buf, format="JPEG", quality=90)
    return buf.getvalue()


class FakeR2:
    def __init__(self, objects):
        self.objects = dict(objects)
        self.gets = []
        self.puts = []

    def get_object(self, Bucket, Key):  # noqa: N803
        self.gets.append(Key)
        if Key not in self.objects:
            raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
        body, ctype = self.objects[Key]
        return {"Body": io.BytesIO(body), "ContentType": ctype}

    def put_object(self, Bucket, Key, Body, ContentType, CacheControl):  # noqa: N803
        self.puts.append(Key)
        self.objects[Key] = (Body, ContentType)


@pytest.fixture
def r2(monkeypatch):
    fake = FakeR2({"uploads/a.jpg": (_jpeg(), "image/jpeg"), "uploads/doc.pdf": (b"%PDF-1.4", "application/pdf")})
    monkeypatch.setattr(settings, "R2_ACCESS_KEY_ID", "test")
    monkeypatch.setattr(web, "_r2", lambda: fake)
    return fake


async def _get(path):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        return await ac.get(path)


async def test_thumbnail_is_small_webp_and_cached_in_r2(r2):
    r = await _get("/web/v1/assets/uploads/a.jpg?w=128")
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/webp"
    assert "immutable" in r.headers["cache-control"]
    img = Image.open(io.BytesIO(r.content))
    assert img.size == (128, 96)
    assert len(r.content) < len(r2.objects["uploads/a.jpg"][0]) / 10
    assert r2.puts == ["thumbs/w128/uploads/a.jpg.webp"]

    # Second request is served from the stored thumbnail, no re-encode.
    r2.gets.clear()
    r = await _get("/web/v1/assets/uploads/a.jpg?w=128")
    assert r.status_code == 200
    assert r2.gets == ["thumbs/w128/uploads/a.jpg.webp"]
    assert r2.puts == ["thumbs/w128/uploads/a.jpg.webp"]


async def test_original_still_served_without_w(r2):
    r = await _get("/web/v1/assets/uploads/a.jpg")
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/jpeg"


async def test_rejects_unlisted_width(r2):
    assert (await _get("/web/v1/assets/uploads/a.jpg?w=99")).status_code == 400


async def test_never_upscales(r2):
    r2.objects["uploads/small.jpg"] = (_jpeg(100, 80), "image/jpeg")
    r = await _get("/web/v1/assets/uploads/small.jpg?w=640")
    assert Image.open(io.BytesIO(r.content)).size == (100, 80)


async def test_non_image_falls_back_to_original(r2):
    r = await _get("/web/v1/assets/uploads/doc.pdf?w=128")
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r2.puts == []


async def test_missing_asset_404(r2):
    assert (await _get("/web/v1/assets/uploads/nope.jpg?w=128")).status_code == 404
