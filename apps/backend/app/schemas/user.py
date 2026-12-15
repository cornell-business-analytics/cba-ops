import uuid

from pydantic import BaseModel

from app.models.user import UserRole


class UserPublic(BaseModel):
    id: uuid.UUID
    email: str
    name: str
    role: UserRole
    is_active: bool
    role_title: str | None = None
    # The user's active membership, so the app can link to "your profile".
    membership_id: uuid.UUID | None = None

    model_config = {"from_attributes": True}


class UserUpdate(BaseModel):
    name: str | None = None
