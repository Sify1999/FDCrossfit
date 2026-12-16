from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.comment import Comment
from app.models.user import User
from app.models.workout import Workout
from app.schemas.comment import CommentCreate, CommentRead
from app.services.comment import create_comment, delete_comment, get_comment_by_id, get_comments_for_workout
from app.services.comment_moderation import check_cooldown, check_duplicate, check_hourly_limit, record_comment
from app.services.notification import notify_comment
from app.services.workout import get_workout_by_date, get_workout_by_id

router = APIRouter(prefix="/workouts/{workout_date}/comments", tags=["comments"])
id_comment_router = APIRouter(prefix="/comments", tags=["comments"])


async def _by_date(db: AsyncSession, day: date) -> Workout:
    workout = await get_workout_by_date(db, day)
    if workout is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workout not found")
    return workout


async def _by_id(db: AsyncSession, workout_id: int) -> Workout:
    workout = await get_workout_by_id(db, workout_id)
    if workout is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workout not found")
    return workout


async def _post(db: AsyncSession, user: User, workout: Workout, data: CommentCreate) -> CommentRead:
    for err in (check_cooldown(user.id), check_hourly_limit(user.id)):
        if err:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, err)

    recent = await db.execute(
        select(Comment.content).where(Comment.user_id == user.id).order_by(Comment.created_at.desc()).limit(5)
    )
    err = check_duplicate(user.id, data.content, list(recent.scalars().all()))
    if err:
        raise HTTPException(status.HTTP_409_CONFLICT, err)

    reply_to_user_id = None
    if data.parent_id is not None:
        parent = await get_comment_by_id(db, data.parent_id)
        if parent is None or parent.workout_id != workout.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Parent comment not found")
        reply_to_user_id = parent.user_id  # who was answered, BEFORE flattening to one level
        if parent.parent_id is not None:
            data.parent_id = parent.parent_id

    comment = await create_comment(db, workout.id, user.id, data)
    record_comment(user.id)
    await notify_comment(db, user, workout, comment.content, comment.id, reply_to_user_id)
    return comment


async def _delete(db: AsyncSession, user: User, comment_id: int) -> None:
    is_coach = user.role in ("coach", "admin")
    if not await delete_comment(db, comment_id, user.id, is_coach):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Comment not found or you don't have permission to delete it")


# ─── By date (home view) ──────────────────────────────────────────────
@router.get("", response_model=list[CommentRead])
async def list_comments(workout_date: date, db: AsyncSession = Depends(get_db)) -> list[CommentRead]:
    """Public — anyone can view comments on a workout (no auth required)."""
    return await get_comments_for_workout(db, (await _by_date(db, workout_date)).id)


@router.post("", response_model=CommentRead, status_code=status.HTTP_201_CREATED)
async def add_comment(
    workout_date: date, data: CommentCreate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> CommentRead:
    return await _post(db, current_user, await _by_date(db, workout_date), data)


@router.delete("/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_comment(
    workout_date: date, comment_id: int,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> None:
    await _delete(db, current_user, comment_id)


# ─── By workout id, legacy paths ──────────────────────────────────────
@router.get("/by-workout-id/{workout_id}", response_model=list[CommentRead])
async def list_comments_by_workout_id(workout_id: int, db: AsyncSession = Depends(get_db)) -> list[CommentRead]:
    return await get_comments_for_workout(db, (await _by_id(db, workout_id)).id)


@router.post("/by-workout-id/{workout_id}", response_model=CommentRead, status_code=status.HTTP_201_CREATED)
async def add_comment_by_workout_id(
    workout_id: int, data: CommentCreate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> CommentRead:
    return await _post(db, current_user, await _by_id(db, workout_id), data)


@router.delete("/by-workout-id/{workout_id}/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_comment_by_workout_id(
    workout_id: int, comment_id: int,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> None:
    await _delete(db, current_user, comment_id)


# ─── By workout id (used by the dashboard) ────────────────────────────
@id_comment_router.get("/workout/{workout_id}", response_model=list[CommentRead])
async def list_comments_by_workout_id_clean(workout_id: int, db: AsyncSession = Depends(get_db)) -> list[CommentRead]:
    return await get_comments_for_workout(db, (await _by_id(db, workout_id)).id)


@id_comment_router.post("/workout/{workout_id}", response_model=CommentRead, status_code=status.HTTP_201_CREATED)
async def add_comment_by_workout_id_clean(
    workout_id: int, data: CommentCreate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> CommentRead:
    return await _post(db, current_user, await _by_id(db, workout_id), data)


@id_comment_router.delete("/workout/{workout_id}/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_comment_by_workout_id_clean(
    workout_id: int, comment_id: int,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> None:
    await _delete(db, current_user, comment_id)