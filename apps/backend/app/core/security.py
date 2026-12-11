from datetime import datetime, timedelta, timezone
from typing import Any

import hashlib
import hmac

import httpx
import structlog
from jose import jwt

from app.core.config import settings

logger = structlog.get_logger()

ALGORITHM = "RS256"
GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


def create_access_token(subject: str, extra: dict[str, Any] | None = None) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {"sub": subject, "exp": expire, "type": "access", **(extra or {})}
    return jwt.encode(payload, settings.JWT_PRIVATE_KEY, algorithm=ALGORITHM)


def create_refresh_token(subject: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload = {"sub": subject, "exp": expire, "type": "refresh"}
    return jwt.encode(payload, settings.JWT_PRIVATE_KEY, algorithm=ALGORITHM)


OAUTH_STATE_TTL_MINUTES = 10


def create_oauth_state(subject: str, purpose: str) -> str:
    """Signed, short-lived `state` for a third-party OAuth round trip.

    The OAuth callback is unauthenticated (Google redirects the browser to it), so the
    callback must only trust a state value this server issued. A bare user id would let
    anyone bind their own Google account's tokens to someone else's user record.
    """
    expire = datetime.now(timezone.utc) + timedelta(minutes=OAUTH_STATE_TTL_MINUTES)
    payload = {"sub": subject, "exp": expire, "type": "oauth_state", "purpose": purpose}
    return jwt.encode(payload, settings.JWT_PRIVATE_KEY, algorithm=ALGORITHM)


def verify_oauth_state(state: str, purpose: str) -> str | None:
    """Return the subject of a valid state issued for `purpose`, else None."""
    try:
        payload = decode_token(state)
    except Exception:
        return None
    if payload.get("type") != "oauth_state" or payload.get("purpose") != purpose:
        return None
    sub = payload.get("sub")
    return sub if isinstance(sub, str) else None


def decode_token(token: str) -> dict[str, Any]:
    return jwt.decode(token, settings.JWT_PUBLIC_KEY, algorithms=[ALGORITHM])


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def verify_token_hash(token: str, hashed: str) -> bool:
    return hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), hashed)


async def verify_google_id_token(id_token: str) -> dict[str, Any]:
    async with httpx.AsyncClient() as client:
        resp = await client.get(GOOGLE_TOKENINFO_URL, params={"id_token": id_token})

    if not resp.is_success:
        logger.warning("google_token_invalid", status=resp.status_code)
        raise ValueError("Invalid Google token")

    payload = resp.json()

    if payload.get("aud") != settings.GOOGLE_CLIENT_ID:
        logger.warning("google_token_audience_mismatch", aud=payload.get("aud"))
        raise ValueError("Invalid Google token: audience mismatch")

    hd = payload.get("hd")
    if hd != settings.ALLOWED_HD:
        logger.warning("google_hd_rejected", hd=hd, allowed=settings.ALLOWED_HD)
        raise ValueError("Only @cornell.edu accounts are allowed")

    logger.info("google_token_verified", email=payload.get("email"), hd=hd)
    return payload
