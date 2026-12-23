"""Direct-message REST and WebSocket endpoints. Every route enforces
participant authorization; the sender identity is always taken from the JWT,
never from the request body. The router commits the DB transaction before
broadcasting over WebSocket so PostgreSQL remains the source of truth.
"""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.dependencies import get_current_user
from app.core.security import decode_token
from app.core.ws_manager import manager
from app.db.session import async_session_factory, get_db
from app.models.conversation import Conversation
from app.models.user import User
from app.schemas.message import (
    ConversationCreate,
    ConversationList,
    ConversationRead,
    MarkReadRequest,
    MessageCreate,
    MessagePage,
    MessageRead,
    UnreadCount,
)
from app.services.message import (
    build_conversation_read,
    check_conversation_rate,
    check_message_rate,
    count_unread_conversations,
    create_message,
    get_or_create_conversation,
    get_participant,
    list_conversations,
    list_messages,
    mark_read,
    record_conversation,
    record_message,
    validate_message_content,
)
from app.services.user import get_user_by_id

log = logging.getLogger(__name__)

router = APIRouter(prefix="/messages", tags=["messages"])

settings = get_settings()
ALLOWED_ORIGINS = {settings.FRONTEND_URL, "http://localhost:3000"}


# ─── WebSocket ────────────────────────────────────────────────────────

@router.websocket("/ws")
async def messages_ws(websocket: WebSocket) -> None:
    """Authenticated WebSocket for real-time message delivery.

    Protocol (JSON frames):
      1. Client -> Server: {"type":"auth","token":"<access JWT>"}
      2. Server -> Client: {"type":"ready","user_id":int}
         or {"type":"error","code":"unauthorized"} + close(4401)
      3. Client -> Server: {"type":"ping"}
      4. Server -> Client: {"type":"pong"}
      5. Server -> Client (events):
         {"type":"message_new","message":{...}}
         {"type":"conversation_read","conversation_id":int,"reader_id":int,"last_read_message_id":int}
         {"type":"unread_count","unread_count":int}
    """
    await websocket.accept()

    origin = websocket.headers.get("origin", "")
    if origin not in ALLOWED_ORIGINS and settings.ENVIRONMENT == "production":
        await websocket.close(code=4403)
        return

    user_id: int | None = None

    try:
        raw = await websocket.receive_text()
        if len(raw) > 4096:
            await websocket.send_json({"type": "error", "code": "frame_too_large"})
            await websocket.close(code=4400)
            return
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("type") != "auth" or not data.get("token"):
            await websocket.send_json({"type": "error", "code": "invalid_auth_frame"})
            await websocket.close(code=4400)
            return

        payload = decode_token(data["token"])
        if payload is None or payload.get("type") != "access":
            await websocket.send_json({"type": "error", "code": "unauthorized"})
            await websocket.close(code=4401)
            return

        try:
            uid = int(str(payload["sub"]))
        except (TypeError, ValueError, KeyError):
            await websocket.send_json({"type": "error", "code": "unauthorized"})
            await websocket.close(code=4401)
            return

        # Re-verify user is active via DB
        async with async_session_factory() as ws_db:
            user = await get_user_by_id(ws_db, uid)
            if user is None or not user.is_active:
                await websocket.send_json({"type": "error", "code": "unauthorized"})
                await websocket.close(code=4401)
                return

        user_id = uid
    except (WebSocketDisconnect, json.JSONDecodeError):
        await websocket.close(code=4400)
        return

    await manager.connect(user_id, websocket)
    try:
        await websocket.send_json({"type": "ready", "user_id": user_id})
    except Exception:  # noqa: BLE001
        await manager.disconnect(user_id, websocket)
        return

    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw) > 4096:
                continue
            try:
                frame = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if isinstance(frame, dict) and frame.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        if user_id is not None:
            await manager.disconnect(user_id, websocket)


# ─── REST endpoints ───────────────────────────────────────────────────

@router.get("/conversations", response_model=ConversationList)
async def list_user_conversations(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ConversationList:
    items = await list_conversations(db, current_user.id)
    unread_count = await count_unread_conversations(db, current_user.id)
    return ConversationList(items=items, unread_count=unread_count)


@router.get("/unread-count", response_model=UnreadCount)
async def get_unread_count(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> UnreadCount:
    return UnreadCount(unread_count=await count_unread_conversations(db, current_user.id))


@router.post("/conversations", response_model=ConversationRead, status_code=status.HTTP_201_CREATED)
async def start_conversation(
    data: ConversationCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    if data.user_id == current_user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot start a conversation with yourself")

    err = check_conversation_rate(current_user.id)
    if err:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, err)

    other = await get_user_by_id(db, data.user_id)
    if other is None or not other.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")

    conv, created = await get_or_create_conversation(db, current_user.id, other.id)
    if created:
        record_conversation(current_user.id)

    read = await build_conversation_read(db, conv, current_user.id)
    status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return JSONResponse(content=read.model_dump(mode="json"), status_code=status_code)


@router.get("/conversations/{conversation_id}", response_model=ConversationRead)
async def get_conversation(
    conversation_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ConversationRead:
    participant = await get_participant(db, conversation_id, current_user.id)
    if participant is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    conv = await db.get(Conversation, conversation_id)
    if conv is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    return await build_conversation_read(db, conv, current_user.id)


@router.get("/conversations/{conversation_id}/messages", response_model=MessagePage)
async def get_messages(
    conversation_id: int,
    before_id: int | None = Query(default=None, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessagePage:
    participant = await get_participant(db, conversation_id, current_user.id)
    if participant is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")

    messages, has_more = await list_messages(db, conversation_id, before_id, limit)
    return MessagePage(
        items=[MessageRead.model_validate(m) for m in messages],
        has_more=has_more,
    )


@router.post("/conversations/{conversation_id}/messages", response_model=MessageRead, status_code=status.HTTP_201_CREATED)
async def send_message(
    conversation_id: int,
    data: MessageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageRead:
    participant = await get_participant(db, conversation_id, current_user.id)
    if participant is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")

    err = validate_message_content(data.content)
    if err:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, err)

    err = check_message_rate(current_user.id)
    if err:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, err)

    # Eagerly load conversation to avoid MissingGreenlet in async context.
    conv = await db.get(Conversation, participant.conversation_id)

    msg = await create_message(db, conv, current_user.id, data.content)
    record_message(current_user.id)

    # Commit before broadcasting — DB is source of truth.
    await db.commit()

    # Broadcast to both participants.
    msg_json = MessageRead.model_validate(msg).model_dump(mode="json")
    peer_id = conv.user2_id if conv.user1_id == current_user.id else conv.user1_id
    await manager.send_to_users(
        [current_user.id, peer_id],
        {"type": "message_new", "message": msg_json, "conversation_id": conversation_id},
    )

    # Send updated unread count to peer (the sender's unread hasn't changed).
    peer_unread = await count_unread_conversations(db, peer_id)
    await manager.send_to_user(peer_id, {"type": "unread_count", "unread_count": peer_unread})

    return MessageRead.model_validate(msg)


@router.put("/conversations/{conversation_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_conversation_read(
    conversation_id: int,
    data: MarkReadRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    participant = await get_participant(db, conversation_id, current_user.id)
    if participant is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")

    pointer = await mark_read(db, participant, data.last_message_id)
    await db.commit()

    # Determine the peer's user id from the conversation directly.
    conv = await db.get(Conversation, conversation_id)
    peer_id = conv.user2_id if conv.user1_id == current_user.id else conv.user1_id if conv else current_user.id
    await manager.send_to_user(
        peer_id,
        {
            "type": "conversation_read",
            "conversation_id": conversation_id,
            "reader_id": current_user.id,
            "last_read_message_id": pointer,
        },
    )

    # Update unread count for this user across their other active sessions.
    unread_count = await count_unread_conversations(db, current_user.id)
    await manager.send_to_user(current_user.id, {"type": "unread_count", "unread_count": unread_count})