"""Notification creation. Every notify_* call is wrapped so a failure here can
never break the comment / log / assignment that triggered it."""

import logging
import re

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import Notification
from app.models.training_cycle import TrainingCycle
from app.models.user import User, UserRole
from app.models.workout import Workout

log = logging.getLogger(__name__)


def _name(user: User) -> str:
    return (user.full_name or "").strip() or user.username


def _preview(text: str, limit: int = 140) -> str:
    t = re.sub(r"\s+", " ", text or "").strip()
    return t if len(t) <= limit else t[: limit - 1] + "…"


def _where(w: Workout, cycle_name: str | None) -> str:
    """"Day 3 of “Strength Block”" (or just the title for date-based workouts)."""
    if not w.day_number:
        return w.title
    return f"Day {w.day_number} of {cycle_name} Cycle" if cycle_name else f"Day {w.day_number}"


async def _cycle_name(db: AsyncSession, workout: Workout) -> str | None:
    if not workout.cycle_id:
        return None
    return (await db.execute(
        select(TrainingCycle.name).where(TrainingCycle.id == workout.cycle_id)
    )).scalar_one_or_none()


async def _staff_ids(db: AsyncSession, exclude: int) -> list[int]:
    result = await db.execute(
        select(User.id).where(
            User.role.in_([UserRole.coach, UserRole.admin]),
            User.is_active.is_(True),
            User.id != exclude,
        )
    )
    return list(result.scalars().all())


async def _safe(db: AsyncSession, work) -> None:
    try:
        async with db.begin_nested():
            await work
    except Exception:  # noqa: BLE001
        log.exception("Could not create notifications")


async def _comment(db, actor, workout, content, comment_id, reply_to_id) -> None:
    where, who = _where(workout, await _cycle_name(db, workout)), _name(actor)
    targets = {uid: ("comment", f"{who} commented on {where}") for uid in await _staff_ids(db, actor.id)}
    if reply_to_id and reply_to_id != actor.id:  # a reply beats the generic "new comment"
        targets[reply_to_id] = ("reply", f"{who} replied to your comment on {where}")
    db.add_all(
        Notification(
            user_id=uid, type=kind, title=title[:255], message=_preview(content), actor_id=actor.id,
            workout_id=workout.id, cycle_id=workout.cycle_id, day_number=workout.day_number,
            comment_id=comment_id,
        )
        for uid, (kind, title) in targets.items()
    )
    await db.flush()


async def notify_comment(db, actor: User, workout: Workout, content: str, comment_id: int | None,
                         reply_to_user_id: int | None) -> None:
    await _safe(db, _comment(db, actor, workout, content, comment_id, reply_to_user_id))


async def _log(db, actor, workout) -> None:
    where = _where(workout, await _cycle_name(db, workout))
    db.add_all(
        Notification(
            user_id=uid, type="log", title=f"{_name(actor)} logged {where}"[:255],
            message=_preview(workout.title), actor_id=actor.id, workout_id=workout.id,
            cycle_id=workout.cycle_id, day_number=workout.day_number,
        )
        for uid in await _staff_ids(db, actor.id)
    )
    await db.flush()


async def notify_log(db, actor: User | None, workout: Workout | None) -> None:
    """Call only when the log is created for the first time."""
    if actor and workout:
        await _safe(db, _log(db, actor, workout))


async def _assigned(db, user_id, cycle_id, actor_id) -> None:
    name = (await db.execute(select(TrainingCycle.name).where(TrainingCycle.id == cycle_id))).scalar_one_or_none()
    if name is None:
        return
    db.add(Notification(user_id=user_id, type="cycle_assigned", title="A new cycle was assigned to you",
                        message=name, actor_id=actor_id, cycle_id=cycle_id))
    await db.flush()


async def notify_cycle_assigned(db, user_id: int, cycle_id: int, actor_id: int | None) -> None:
    if user_id != actor_id:
        await _safe(db, _assigned(db, user_id, cycle_id, actor_id))


async def _default(db, cycle, actor) -> None:
    already = exists().where(
        Notification.user_id == User.id, Notification.type == "cycle_default",
        Notification.cycle_id == cycle.id, Notification.is_read.is_(False),
    )
    ids = (await db.execute(
        select(User.id).where(User.role == UserRole.member, User.is_active.is_(True),
                              User.id != actor.id, ~already)
    )).scalars().all()
    db.add_all(
        Notification(user_id=uid, type="cycle_default", title="A new default cycle is available",
                     message=cycle.name, actor_id=actor.id, cycle_id=cycle.id)
        for uid in ids
    )
    await db.flush()


async def notify_cycle_default(db, cycle: TrainingCycle, actor: User) -> None:
    await _safe(db, _default(db, cycle, actor))