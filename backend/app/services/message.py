"""Direct-message service — conversation get-or-create, history, sending,
read tracking and unread counting. PostgreSQL is the source of truth; the
router commits before any WebSocket broadcast.

Rate limiting follows the same in-memory pattern as comment_moderation
(single uvicorn worker). Message contents are never logged here.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field

from sqlalchemy import exists, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.conversation import Conversation, ConversationParticipant
from app.models.message import MESSAGE_MAX_LENGTH, Message
from app.models.user import User
from app.schemas.message import ConversationRead, MessageRead
from app.schemas.user import UserPublic

# ─── Configurable limits ──────────────────────────────────────────────
MESSAGE_COOLDOWN_SECONDS: float = 2
"""Minimum seconds between two messages from the same user."""
MESSAGE_MAX_PER_HOUR: int = 120
"""Rolling-hour cap on messages per user."""
CONVERSATION_MAX_PER_HOUR: int = 30
"""Rolling-hour cap on new-conversation attempts per user."""
LOOKUP_MAX_PER_MINUTE: int = 30
"""Rolling-minute cap on user lookups (anti-enumeration)."""

HISTORY_PAGE_SIZE: int = 50
HISTORY_MAX_PAGE_SIZE: int = 100
CONVERSATION_LIST_LIMIT: int = 100


# ─── In-memory rate-limit store ───────────────────────────────────────
@dataclass
class _RateStore:
    cooldown: dict[int, float] = field(default_factory=dict)
    windows: dict[str, dict[int, list[float]]] = field(default_factory=dict)

    def over_limit(self, bucket: str, user_id: int, limit: int, window: float) -> bool:
        now = time.time()
        events = self.windows.setdefault(bucket, {}).setdefault(user_id, [])
        events[:] = [t for t in events if t > now - window]
        return len(events) >= limit

    def record(self, bucket: str, user_id: int) -> None:
        self.windows.setdefault(bucket, {}).setdefault(user_id, []).append(time.time())


_rate_store = _RateStore()


def reset_rate_store_for_testing() -> None:
    _rate_store.cooldown.clear()
    _rate_store.windows.clear()


def check_message_rate(user_id: int) -> str | None:
    last = _rate_store.cooldown.get(user_id)
    if last is not None:
        elapsed = time.time() - last
        if elapsed < MESSAGE_COOLDOWN_SECONDS:
            remaining = int(MESSAGE_COOLDOWN_SECONDS - elapsed) + 1
            return f"You're sending messages too fast — try again in ~{remaining}s"
    if _rate_store.over_limit("message", user_id, MESSAGE_MAX_PER_HOUR, 3600):
        return f"You have reached the limit of {MESSAGE_MAX_PER_HOUR} messages per hour"
    return None


def record_message(user_id: int) -> None:
    _rate_store.cooldown[user_id] = time.time()
    _rate_store.record("message", user_id)


def check_conversation_rate(user_id: int) -> str | None:
    if _rate_store.over_limit("conversation", user_id, CONVERSATION_MAX_PER_HOUR, 3600):
        return "You have started too many conversations recently — please try again later"
    return None


def record_conversation(user_id: int) -> None:
    _rate_store.record("conversation", user_id)


def check_lookup_rate(user_id: int) -> str | None:
    if _rate_store.over_limit("lookup", user_id, LOOKUP_MAX_PER_MINUTE, 60):
        return "Too many lookups — please wait a moment and try again"
    return None


def record_lookup(user_id: int) -> None:
    _rate_store.record("lookup", user_id)


# ─── Content sanitization ─────────────────────────────────────────────
def sanitize_message(raw: str) -> str:
    """Strip HTML tags (defence in depth — the frontend also renders messages
    as plain text) while preserving chat line breaks."""
    text = raw.strip()
    text = re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)
    text = re.sub(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", "", text, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<\s*style[^>]*>.*?<\s*/\s*style\s*>", "", text, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<[^>]*>", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def validate_message_content(raw: str) -> str | None:
    cleaned = sanitize_message(raw)
    if not cleaned:
        return "Message cannot be empty"
    if len(cleaned) > MESSAGE_MAX_LENGTH:
        return f"Message must be {MESSAGE_MAX_LENGTH} characters or fewer"
    return None


# ─── Conversations ────────────────────────────────────────────────────
async def get_conversation_by_pair(db: AsyncSession, a: int, b: int) -> Conversation | None:
    u1, u2 = sorted((a, b))
    return (await db.execute(
        select(Conversation).where(Conversation.user1_id == u1, Conversation.user2_id == u2)
    )).scalar_one_or_none()


async def get_or_create_conversation(
    db: AsyncSession, user_id: int, other_id: int
) -> tuple[Conversation, bool]:
    """Race-safe get-or-create. The unique pair constraint plus ON CONFLICT
    means two simultaneous requests can never produce duplicate threads."""
    u1, u2 = sorted((user_id, other_id))
    existing = await get_conversation_by_pair(db, user_id, other_id)
    if existing is not None:
        return existing, False

    result = await db.execute(
        pg_insert(Conversation)
        .values(user1_id=u1, user2_id=u2)
        .on_conflict_do_nothing(constraint="uq_conversations_pair")
        .returning(Conversation.id)
    )
    new_id = result.scalar_one_or_none()
    if new_id is not None:
        await db.execute(
            pg_insert(ConversationParticipant)
            .values([
                {"conversation_id": new_id, "user_id": u1},
                {"conversation_id": new_id, "user_id": u2},
            ])
            .on_conflict_do_nothing(constraint="uq_participants_conv_user")
        )
    conv = await get_conversation_by_pair(db, user_id, other_id)
    assert conv is not None
    return conv, new_id is not None


async def get_participant(
    db: AsyncSession, conversation_id: int, user_id: int
) -> ConversationParticipant | None:
    """Authorization gate — None means the user is NOT in this conversation."""
    return (await db.execute(
        select(ConversationParticipant).where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
        )
    )).scalar_one_or_none()

async def count_unread_conversations(db: AsyncSession, user_id: int) -> int:
    """Number of conversations with at least one unread *incoming* message.
    Several unread messages in one thread count once."""
    unread_exists = exists(
        select(1).select_from(Message).where(
            Message.conversation_id == ConversationParticipant.conversation_id,
            Message.sender_id != user_id,
            Message.id > func.coalesce(ConversationParticipant.last_read_message_id, 0),
        )
    )
    return (await db.execute(
        select(func.count()).select_from(ConversationParticipant).where(
            ConversationParticipant.user_id == user_id, unread_exists
        )
    )).scalar_one()


async def _load_maps(
    db: AsyncSession, convs: list[Conversation], user_id: int
) -> tuple[dict, dict, tuple[dict, dict], dict]:
    """Batch-load peers, last messages, read pointers and per-thread max
    incoming message id — four queries total, no N+1."""
    ids = [c.id for c in convs]
    peer_ids = {c.user2_id if c.user1_id == user_id else c.user1_id for c in convs}
    users = {}
    if peer_ids:
        users = {u.id: u for u in (await db.execute(
            select(User).where(User.id.in_(peer_ids))
        )).scalars().all()}

    last = {}
    if ids:
        last_rows = (await db.execute(
            select(Message).where(Message.conversation_id.in_(ids))
            .order_by(Message.conversation_id, Message.id.desc())
            .distinct(Message.conversation_id)
        )).scalars().all()
        last = {m.conversation_id: m for m in last_rows}

    mine: dict[int, int | None] = {}
    theirs: dict[int, int | None] = {}
    if ids:
        parts = (await db.execute(
            select(ConversationParticipant).where(ConversationParticipant.conversation_id.in_(ids))
        )).scalars().all()
        for p in parts:
            if p.user_id == user_id:
                mine[p.conversation_id] = p.last_read_message_id
            else:
                theirs[p.conversation_id] = p.last_read_message_id

    peer_max: dict[int, int] = {}
    if ids:
        peer_max_rows = (await db.execute(
            select(Message.conversation_id, func.max(Message.id))
            .where(Message.conversation_id.in_(ids), Message.sender_id != user_id)
            .group_by(Message.conversation_id)
        )).all()
        peer_max = {cid: mid for cid, mid in peer_max_rows}
    return users, last, (mine, theirs), peer_max


def _assemble(
    conv: Conversation, user_id: int, users: dict, last: dict,
    pointers: tuple[dict, dict], peer_max: dict,
) -> ConversationRead:
    mine, theirs = pointers
    peer_id = conv.user2_id if conv.user1_id == user_id else conv.user1_id
    last_msg = last.get(conv.id)
    unread = peer_max.get(conv.id, 0) > (mine.get(conv.id) or 0)
    return ConversationRead(
        id=conv.id,
        other_user=UserPublic.model_validate(users[peer_id]),
        last_message=MessageRead.model_validate(last_msg) if last_msg else None,
        last_message_at=conv.last_message_at,
        unread=unread,
        last_read_message_id=mine.get(conv.id),
        other_last_read_message_id=theirs.get(conv.id),
    )


async def list_conversations(db: AsyncSession, user_id: int) -> list[ConversationRead]:
    convs = list((await db.execute(
        select(Conversation)
        .where((Conversation.user1_id == user_id) | (Conversation.user2_id == user_id))
        # Order by the most recent message id (subquery avoids stale column issues).
        .order_by(
            select(func.max(Message.id))
            .where(Message.conversation_id == Conversation.id)
            .correlate(Conversation)
            .scalar_subquery()
            .desc()
            .nulls_last(),
            Conversation.id.desc()
        )
        .limit(CONVERSATION_LIST_LIMIT)
    )).scalars().all())
    if not convs:
        return []
    users, last, pointers, peer_max = await _load_maps(db, convs, user_id)
    return [_assemble(c, user_id, users, last, pointers, peer_max) for c in convs]


async def build_conversation_read(
    db: AsyncSession, conv: Conversation, user_id: int
) -> ConversationRead:
    users, last, pointers, peer_max = await _load_maps(db, [conv], user_id)
    return _assemble(conv, user_id, users, last, pointers, peer_max)

# ─── Messages ─────────────────────────────────────────────────────────
async def list_messages(
    db: AsyncSession, conversation_id: int, before_id: int | None, limit: int
) -> tuple[list[Message], bool]:
    """Cursor pagination — newest `limit` messages older than `before_id`,
    returned in chronological order, plus a has_more flag."""
    stmt = select(Message).where(Message.conversation_id == conversation_id)
    if before_id is not None:
        stmt = stmt.where(Message.id < before_id)
    rows = list((await db.execute(
        stmt.order_by(Message.id.desc()).limit(limit + 1)
    )).scalars().all())
    has_more = len(rows) > limit
    rows = rows[:limit]
    rows.reverse()
    return rows, has_more


async def create_message(
    db: AsyncSession, conv: Conversation, sender_id: int, raw_content: str,
    log_reply: dict | None = None,
) -> Message:
    msg = Message(
        conversation_id=conv.id,
        sender_id=sender_id,
        content=sanitize_message(raw_content),
        log_reply=log_reply,
    )
    db.add(msg)
    await db.flush()
    # Update both the timestamp and the monotonically-increasing message id
    # so conversation-list ordering is reliable even under rapid sends.
    await db.execute(
        update(Conversation).where(Conversation.id == conv.id).values(
            last_message_at=msg.created_at,
            last_message_id=msg.id,
        )
    )
    conv.last_message_at = msg.created_at
    conv.last_message_id = msg.id
    return msg


async def mark_read(
    db: AsyncSession, participant: ConversationParticipant, message_id: int
) -> int | None:
    """Advance the read pointer, never move it backwards (GREATEST keeps
    concurrent mark-reads safe). The id is clamped to a real message in this
    conversation so a manipulated payload can't set an arbitrary pointer."""
    clamped = (await db.execute(
        select(func.max(Message.id)).where(
            Message.conversation_id == participant.conversation_id,
            Message.id <= message_id,
        )
    )).scalar_one()
    if clamped is None:
        return participant.last_read_message_id
    await db.execute(
        update(ConversationParticipant)
        .where(ConversationParticipant.id == participant.id)
        .values(last_read_message_id=func.greatest(
            func.coalesce(ConversationParticipant.last_read_message_id, 0), clamped
        ))
    )
    return (await db.execute(
        select(ConversationParticipant.last_read_message_id)
        .where(ConversationParticipant.id == participant.id)
    )).scalar_one()
