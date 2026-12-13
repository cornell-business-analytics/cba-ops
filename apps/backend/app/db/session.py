from collections.abc import AsyncGenerator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

# Every round trip to Postgres counts: the API and the database are on a
# private network but not always in the same region, so each statement costs
# a full network round trip. Keep the per-request statement count low.
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    # No pool_pre_ping: it costs BEGIN + ping + ROLLBACK (2-3 round trips) on
    # every checkout. Recycling connections handles stale ones instead; a
    # connection dropped mid-request is invalidated by SQLAlchemy automatically.
    pool_recycle=1800,
    pool_size=10,
    max_overflow=20,
)

# Read-only requests don't need a transaction: in AUTOCOMMIT mode there is no
# BEGIN/COMMIT, saving two round trips on every GET.
_autocommit_engine = engine.execution_options(isolation_level="AUTOCOMMIT")

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

ReadSessionLocal = async_sessionmaker(
    _autocommit_engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

_READ_METHODS = {"GET", "HEAD", "OPTIONS"}


async def get_write_db() -> AsyncGenerator[AsyncSession, None]:
    """Transactional session: commits on success, rolls back on error."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_db(request: Request) -> AsyncGenerator[AsyncSession, None]:
    """Default session dependency.

    GET/HEAD/OPTIONS get an autocommit session (no BEGIN/COMMIT round trips).
    A GET that needs several writes to be atomic should depend on
    get_write_db instead. Everything else gets a transactional session.
    """
    if request.method in _READ_METHODS:
        async with ReadSessionLocal() as session:
            yield session
        return
    async for session in get_write_db():
        yield session
