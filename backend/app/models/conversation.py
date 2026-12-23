from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.base_mixin import TimestampMixin


class Conversation(Base, TimestampMixin):
    """A private one-to-one thread. The pair is stored ordered (user1_id <
    user2_id) so the unique constraint makes duplicate conversations
    impossible, even under concurrent creation."""

    __tablename__ = "conversations"
    __table_args__ = (
        UniqueConstraint("user1_id", "user2_id", name="uq_conversations_pair"),
        CheckConstraint("user1_id < user2_id", name="ck_conversations_pair_ordered"),
        Index("ix_conversations_user1_last", "user1_id", "last_message_at"),
        Index("ix_conversations_user2_last", "user2_id", "last_message_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user1_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user2_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Bumped on every persisted message; drives conversation-list ordering.
    last_message_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Monotonically increasing pointer for reliable ordering when timestamps
    # are equal (e.g. rapid messages within the same microsecond).
    last_message_id: Mapped[int | None] = mapped_column(
        Integer, nullable=True, index=True
    )

    participants: Mapped[list["ConversationParticipant"]] = relationship(
        back_populates="conversation", lazy="selectin", cascade="all, delete-orphan"
    )


class ConversationParticipant(Base, TimestampMixin):
    """Per-user read pointer for a conversation. `last_read_message_id` only
    ever advances, which keeps read-state updates race-safe."""

    __tablename__ = "conversation_participants"
    __table_args__ = (
        UniqueConstraint("conversation_id", "user_id", name="uq_participants_conv_user"),
        Index("ix_participants_user_conv", "user_id", "conversation_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    # Plain integer (no FK) — message ids are monotonic, and this avoids a
    # circular dependency between the two tables during migration.
    last_read_message_id: Mapped[int | None] = mapped_column(Integer, nullable=True)

    conversation: Mapped["Conversation"] = relationship(back_populates="participants")
