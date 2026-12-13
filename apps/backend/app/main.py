from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.config import settings
from app.core.middleware import RequestTimingMiddleware, add_cors, limiter
from app.db.session import engine
from app.modules.ops.router import router as ops_router
from app.modules.web.alumni import router as alumni_web_router
from app.modules.web.contact import router as contact_router
from app.modules.web.router import router as web_router

logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("startup", env=settings.APP_ENV)
    yield
    await engine.dispose()
    logger.info("shutdown")


app = FastAPI(
    title="CBA Platform API",
    version="1.0.0",
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url=None,
    lifespan=lifespan,
)

add_cors(app)
app.add_middleware(RequestTimingMiddleware)
# Added last so it runs first: rewrites request.client from X-Forwarded-For (trusted
# proxies only) before rate limiting or logging read the client address.
app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=settings.TRUSTED_PROXY_IPS)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.include_router(web_router, prefix="/web/v1")
app.include_router(contact_router, prefix="/web/v1")
app.include_router(alumni_web_router, prefix="/web/v1")
app.include_router(ops_router, prefix="/ops/v1")


@app.get("/health")
async def health():
    return {"status": "ok", "env": settings.APP_ENV}
