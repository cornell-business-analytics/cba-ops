"""Cloudflare R2 (S3 API) access, shared by every module that stores files.

boto3 is synchronous. Call it through `run_sync` (or the helpers below) from async
code so a slow upload never blocks the event loop, and with it every other request.
"""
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
