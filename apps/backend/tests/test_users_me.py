"""/users/me tells the app which membership is yours, so it can link to your profile."""
import uuid

from app.db.base import Base
from app.main import app
from app.models.membership import Membership
from app.modules.ops.deps import get_current_user


async def _setup(db_session):
    await db_session.run_sync(lambda s: Base.metadata.create_all(s.connection(), tables=[Membership.__table__]))
    me = await app.dependency_overrides[get_current_user](x_test_user="member")
    db_session.add(me)
    await db_session.flush()
    return me


async def test_me_includes_my_active_membership(db_session, member_client):
    me = await _setup(db_session)
    old = Membership(id=uuid.uuid4(), user_id=me.id, role_title="Analyst", is_active=False)
    current = Membership(id=uuid.uuid4(), user_id=me.id, role_title="Project Manager")
    db_session.add_all([old, current])
    await db_session.commit()

    res = await member_client.get("/ops/v1/users/me")
    assert res.status_code == 200
    body = res.json()
    assert body["membership_id"] == str(current.id)
    assert body["role_title"] == "Project Manager"


async def test_me_without_membership(db_session, member_client):
    await _setup(db_session)
    await db_session.commit()

    res = await member_client.get("/ops/v1/users/me")
    assert res.status_code == 200
    assert res.json()["membership_id"] is None
