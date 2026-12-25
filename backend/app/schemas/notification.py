from datetime import datetime

from pydantic import BaseModel


class NotificationRead(BaseModel):
    id: int
    type: str
    title: str
    message: str | None = None
    cycle_id: int | None = None
    day_number: int | None = None
    workout_id: int | None = None
    comment_id: int | None = None
    actor_id: int | None = None
    is_read: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class NotificationList(BaseModel):
    items: list[NotificationRead]
    unread_count: int