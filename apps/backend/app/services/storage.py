"""Cloudflare R2 (S3 API) access, shared by every module that stores files.

boto3 is synchronous. Call it through `run_sync` (or the helpers below) from async
code so a slow upload never blocks the event loop, and with it every other request.
"""
import hashlib
import hmac
import time
from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config
from starlette.concurrency import run_in_threadpool

from app.core.config import settings


@lru_cache(maxsize=1)
def r2_client() -> Any:
    """One client per process; boto3 clients are thread-safe and cost tens of ms to build."""
    return boto3.client(
        "s3",
        endpoint_url=f"https://{settings.R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=settings.R2_ACCESS_KEY_ID,
        aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
        config=Config(signature_version="s3v4"),
        region_name="auto",
    )


async def put_object(key: str, body: bytes, content_type: str, **extra: Any) -> None:
    await run_in_threadpool(
        r2_client().put_object,
        Bucket=settings.R2_BUCKET_NAME,
        Key=key,
        Body=body,
        ContentType=content_type,
        **extra,
    )


async def get_bytes(key: str) -> bytes:
    obj = await run_in_threadpool(r2_client().get_object, Bucket=settings.R2_BUCKET_NAME, Key=key)
    return await run_in_threadpool(obj["Body"].read)


def _delete_prefix_sync(prefix: str) -> int:
    client = r2_client()
    keys: list[dict[str, str]] = []
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=settings.R2_BUCKET_NAME, Prefix=prefix):
        keys.extend({"Key": obj["Key"]} for obj in page.get("Contents", []))
    for i in range(0, len(keys), 1000):  # R2 accepts up to 1000 keys per call
        client.delete_objects(Bucket=settings.R2_BUCKET_NAME, Delete={"Objects": keys[i : i + 1000]})
    return len(keys)


async def delete_prefix(prefix: str) -> int:
    """Delete every object under `prefix`. Returns how many were deleted."""
    return await run_in_threadpool(_delete_prefix_sync, prefix)


# ---------------------------------------------------------------------------
# URLs. Nothing is served from the bucket directly: every image goes through
# the API's asset proxy (/web/v1/assets/{key}), so the bucket can stay private.
# ---------------------------------------------------------------------------

# Applicant photos: the proxy only serves these with a valid, unexpired signature,
# and only the signed-in ops API hands such links out.
PRIVATE_MARKER = "uploads/candidates/"
_SIGNED_TTL = 86400  # links work for 1-2 days; see _expiry()


def _signing_key() -> bytes:
    # Derived from the JWT key so no new secret is needed; the prefix keeps it
    # from being usable as anything but an asset-link key.
    return hashlib.sha256(b"cba-asset-url:" + settings.JWT_PRIVATE_KEY.encode()).digest()


def _signature(key: str, exp: int) -> str:
    return hmac.new(_signing_key(), f"{key}:{exp}".encode(), hashlib.sha256).hexdigest()[:32]


def _expiry(now: float | None = None) -> int:
    # Rounded to the next UTC day boundary plus a day, so a photo's link stays the
    # same all day and browsers can keep reusing their cached copy.
    t = int(now if now is not None else time.time())
    return (t // _SIGNED_TTL + 2) * _SIGNED_TTL


def is_private(key: str) -> bool:
    return PRIVATE_MARKER in key  # also covers thumbs/w*/uploads/candidates/...


def verify_signature(key: str, exp: str | None, sig: str | None) -> bool:
    if not exp or not sig or not exp.isdigit() or int(exp) < time.time():
        return False
    return hmac.compare_digest(_signature(key, int(exp)), sig)


def key_from_url(url: str) -> str | None:
    """The R2 key in any stored form: raw bucket URL, proxy URL, or bare key."""
    idx = url.find("uploads/")
    return url[idx:].split("?", 1)[0] if idx != -1 else None


def asset_url(url: str | None) -> str | None:
    """The URL to hand to a browser (or the design agent) for a stored asset."""
    if not url or not settings.API_BASE_URL:
        return url
    key = key_from_url(url)
    if key is None:
        return url  # not one of ours (e.g. an external link)
    out = f"{settings.API_BASE_URL}/web/v1/assets/{key}"
    if is_private(key):
        exp = _expiry()
        out += f"?exp={exp}&sig={_signature(key, exp)}"
    return out
