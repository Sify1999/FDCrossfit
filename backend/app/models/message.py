from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.base_mixin import TimestampMixin

MESSAGE_MAX_LENGTH = 2000


class Message(Base, TimestampMixin):
    """One private text message. PostgreSQL is the source of truth — the
    WebSocket layer only broadcasts rows that were committed first."""

    __tablename__ = "messages"
    __table_args__ = (
        # Covers history pagination (WHERE conversation_id = ? AND id < ?
        # ORDER BY id DESC) and unread checks in one index.
        Index("ix_messages_conversation_id_id", "conversation_id", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False
    )
    sender_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    content: Mapped[str] = mapped_column(String(MESSAGE_MAX_LENGTH), nullable=False)
    # Set only for a coach's reply to a workout log; NULL for normal messages.
    log_reply: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True), nullable=True)
