"""Tell the public website to refresh cached pages after data changes."""
import logging

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)


async def revalidate(*tags: str) -> None:
    """Revalidate these cache tags on the website. Never raises: the change already
    saved, and the website re-fetches on its own within a minute (lib/api.ts) if this fails."""
    url = f"{settings.WEBSITE_URL}/api/revalidate"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            for tag in tags:
                resp = await client.post(url, params={"secret": settings.REVALIDATE_SECRET, "tag": tag})
                if resp.status_code != 200:
                    logger.warning("revalidate %s failed: %s", tag, resp.status_code)
    except httpx.HTTPError as exc:
        logger.warning("revalidate %s request error: %s", ",".join(tags), exc)
