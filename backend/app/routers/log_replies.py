"""Coach replies to an athlete's workout log, delivered as a direct message."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user, require_coach
from app.core.ws_manager import manager
from app.db.session import get_db
from app.models.training_cycle import TrainingCycle
from app.models.user import User
from app.schemas.message import MessageCreate, MessageRead
from app.services.cycle_assignment import user_can_view_cycle
from app.services.message import (
    check_message_rate,
    count_unread_conversations,
    create_message,
    get_or_create_conversation,
    record_message,
    validate_message_content,
)
from app.services.user import get_user_by_id
from app.services.workout import get_workout_by_id
from app.services.workout_log import get_workout_log

router = APIRouter(prefix="/log-replies", tags=["log-replies"])


@router.get("/workout/{workout_id}")
async def locate_workout(
    workout_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    """Where a replied-to workout lives NOW (days can be moved after a reply)."""
    workout = await get_workout_by_id(db, workout_id)
    if (
        workout is None
        or workout.cycle_id is None
        or workout.day_number is None
        or not await user_can_view_cycle(db, current_user, workout.cycle_id)
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workout not found")
    return {"cycle_id": workout.cycle_id, "day_number": workout.day_number}


@router.post(
    "/{workout_id}/athletes/{athlete_id}",
    response_model=MessageRead,
    status_code=status.HTTP_201_CREATED,
)
async def reply_to_log(
    workout_id: int,
    athlete_id: int,
    data: MessageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> MessageRead:
    if athlete_id == current_user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't reply to your own log")

    athlete = await get_user_by_id(db, athlete_id)
    if athlete is None or not athlete.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Athlete not found")

    workout = await get_workout_by_id(db, workout_id)
    if workout is None or workout.cycle_id is None or workout.day_number is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This workout no longer exists")
    if await get_workout_log(db, workout_id, athlete_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This athlete has no log for that day")
    cycle = await db.get(TrainingCycle, workout.cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")

    err = validate_message_content(data.content)
    if err:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, err)
    err = check_message_rate(current_user.id)
    if err:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, err)

    # Reuses the existing thread between these two people, or creates one.
    conv, _ = await get_or_create_conversation(db, current_user.id, athlete_id)

    # A snapshot, so later renames or moved days never rewrite old messages.
    context = {
        "workout_id": workout.id,
        "cycle_id": cycle.id,
        "cycle_name": cycle.name,
        "day_number": workout.day_number,
        "coach_name": (current_user.full_name or "").strip() or current_user.username,
    }
    msg = await create_message(db, conv, current_user.id, data.content, log_reply=context)
    record_message(current_user.id)
    await db.commit()  # commit before broadcasting

    read = MessageRead.model_validate(msg)
    await manager.send_to_users(
        [current_user.id, athlete_id],
        {"type": "message_new", "message": read.model_dump(mode="json"), "conversation_id": conv.id},
    )
    unread = await count_unread_conversations(db, athlete_id)
    await manager.send_to_user(athlete_id, {"type": "unread_count", "unread_count": unread})
    return read
