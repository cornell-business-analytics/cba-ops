"""The session dependency picks autocommit for reads and a transaction for writes."""
from types import SimpleNamespace

from app.db import session as db_session


async def _first(gen):
    s = await gen.__anext__()
    await gen.aclose()
    return s


async def test_get_requests_use_autocommit_session():
    s = await _first(db_session.get_db(SimpleNamespace(method="GET")))
    assert s.bind.get_execution_options().get("isolation_level") == "AUTOCOMMIT"


async def test_write_requests_use_transactional_session():
    for method in ("POST", "PATCH", "PUT", "DELETE"):
        s = await _first(db_session.get_db(SimpleNamespace(method=method)))
        assert s.bind.get_execution_options().get("isolation_level") != "AUTOCOMMIT"


async def test_engine_skips_pre_ping():
    assert db_session.engine.pool._pre_ping is False
