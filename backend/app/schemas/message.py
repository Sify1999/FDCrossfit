from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.message import MESSAGE_MAX_LENGTH
from app.schemas.user import UserPublic


class ConversationCreate(BaseModel):
    user_id: int = Field(gt=0)


class MessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=MESSAGE_MAX_LENGTH)

    @field_validator("content")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Message cannot be empty")
        return v


class MarkReadRequest(BaseModel):
    last_message_id: int = Field(ge=0)


class LogReplyContext(BaseModel):
    workout_id: int
    cycle_id: int
    cycle_name: str
    day_number: int
    coach_name: str


class MessageRead(BaseModel):
    id: int
    conversation_id: int
    sender_id: int
    content: str
    created_at: datetime
    log_reply: LogReplyContext | None = None

    model_config = {"from_attributes": True}


class MessagePage(BaseModel):
    # Chronological (oldest first) — ready to render top-to-bottom.
    items: list[MessageRead]
    has_more: bool


class ConversationRead(BaseModel):
    id: int
    other_user: UserPublic
    last_message: MessageRead | None = None
    last_message_at: datetime | None = None
    unread: bool = False
    # My read pointer, and the peer's (for "Read" receipts on my messages).
    last_read_message_id: int | None = None
    other_last_read_message_id: int | None = None


class ConversationList(BaseModel):
    items: list[ConversationRead]
    unread_count: int


class UnreadCount(BaseModel):
    unread_count: int
