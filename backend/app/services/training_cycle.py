"""Training Cycle service — CRUD for training cycles."""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select, update, delete as sa_delete
from sqlalchemy.ext.asyncio import AsyncSession
import copy
from app.models.training_cycle import TrainingCycle
from app.models.workout import Workout
from app.schemas.training_cycle import TrainingCycleCreate, TrainingCycleUpdate

# Iran has used a fixed UTC+03:30 offset since 2022 (no DST), so we don't need
# a tz database to know what "today" is for the gym.
_IRAN_OFFSET = timedelta(hours=3, minutes=30)


def today_iran() -> date:
    """Today's calendar date in Iran."""
    return (datetime.now(timezone.utc) + _IRAN_OFFSET).date()


async def list_cycles(db: AsyncSession) -> list[TrainingCycle]:
    result = await db.execute(
        select(TrainingCycle).order_by(TrainingCycle.created_at.desc())
    )
    return list(result.scalars().all())


async def get_cycle_by_id(db: AsyncSession, cycle_id: int) -> TrainingCycle | None:
    result = await db.execute(
        select(TrainingCycle).where(TrainingCycle.id == cycle_id)
    )
    return result.scalar_one_or_none()


async def create_cycle(
    db: AsyncSession, data: TrainingCycleCreate, created_by_id: int | None
) -> TrainingCycle:
    cycle = TrainingCycle(
        name=data.name,
        day_count=30,  # default 30 days
        start_date=today_iran(),
        created_by_id=created_by_id,
    )
    db.add(cycle)
    await db.flush()
    await db.refresh(cycle)
    return cycle



async def update_cycle(
    db: AsyncSession, cycle_id: int, data: TrainingCycleUpdate
) -> TrainingCycle | None:
    cycle = (
        await db.execute(
            select(TrainingCycle).where(TrainingCycle.id == cycle_id).with_for_update()
        )
    ).scalar_one_or_none()
    if cycle is None:
        return None
    if data.name is not None:
        cycle.name = data.name
    if data.day_count is not None:
        new_count = min(data.day_count, MAX_CYCLE_DAYS)
        if new_count != cycle.day_count:
            # Everything past the shorter of the old and new length goes.
            await db.execute(
                sa_delete(Workout).where(
                    Workout.cycle_id == cycle_id,
                    Workout.day_number > min(cycle.day_count, new_count),
                )
            )
            cycle.day_count = new_count
    await db.flush()
    await db.refresh(cycle)
    return cycle

async def delete_cycle(db: AsyncSession, cycle_id: int) -> bool:
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        return False
    await db.delete(cycle)
    return True


async def list_cycle_workouts(
    db: AsyncSession, cycle_id: int, day_from: int, day_to: int
) -> list[Workout]:
    """Fetch all workouts for a cycle in a day range, ordered by day_number."""
    result = await db.execute(
        select(Workout)
        .where(
            Workout.cycle_id == cycle_id,
            Workout.day_number >= day_from,
            Workout.day_number <= day_to,
        )
        .order_by(Workout.day_number)
    )
    return list(result.scalars().all())


async def get_cycle_workout_by_day(
    db: AsyncSession, cycle_id: int, day_number: int
) -> Workout | None:
    result = await db.execute(
        select(Workout).where(
            Workout.cycle_id == cycle_id,
            Workout.day_number == day_number,
        )
    )
    return result.scalar_one_or_none()


async def upsert_cycle_workout(
    db: AsyncSession,
    cycle_id: int,
    day_number: int,
    title: str,
    coach_name: str | None,
    sections: list[dict],
    created_by_id: int | None,
    is_rest_day: bool = False,
) -> Workout:
    workout = await get_cycle_workout_by_day(db, cycle_id, day_number)
    if is_rest_day:
        sections = []
    if workout is None:
        workout = Workout(
            cycle_id=cycle_id,
            day_number=day_number,
            title=title,
            coach_name=coach_name,
            sections=sections,
            is_rest_day=is_rest_day,
            created_by_id=created_by_id,
        )
        db.add(workout)
    else:
        workout.title = title
        workout.coach_name = coach_name
        workout.sections = sections
        workout.is_rest_day = is_rest_day
    await db.flush()
    await db.refresh(workout)
    return workout


async def delete_cycle_workout(
    db: AsyncSession, cycle_id: int, day_number: int
) -> bool:
    workout = await get_cycle_workout_by_day(db, cycle_id, day_number)
    if workout is None:
        return False
    await db.delete(workout)
    return True


async def set_default_cycle(db, cycle_id: int):
    """Make this cycle THE default one. The previous default (if any) is
    cleared first, in the same transaction. Raises IntegrityError if another
    request won the race — the router turns that into a 409."""
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        return None
    if cycle.is_default:
        return cycle
    await db.execute(
        update(TrainingCycle)
        .where(TrainingCycle.is_default.is_(True))
        .values(is_default=False)
    )
    cycle.is_default = True
    await db.flush()
    await db.refresh(cycle)
    return cycle


async def clear_default_cycle(db, cycle_id: int):
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        return None
    if cycle.is_default:
        cycle.is_default = False
        await db.flush()
        await db.refresh(cycle)
    return cycle


MAX_CYCLE_DAYS = 999


class CycleAppendError(Exception):
    """A problem the coach should read, with the HTTP status to answer with."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


async def append_cycle(
    db: AsyncSession, target_id: int, source_id: int, created_by_id: int | None
) -> tuple[TrainingCycle, int, int, int]:
    """Copy every programmed day of `source` to the end of `target`.

    Day N of the source becomes day (target.day_count + N) of the target, and
    the target grows by source.day_count days. The source is never changed.
    Returns (target, copied_workouts, first_new_day, last_new_day)."""
    if target_id == source_id:
        raise CycleAppendError(400, "A cycle can't be appended to itself.")

    # Lock the target row: two coaches appending at the same moment run one
    # after the other instead of both starting from the same day_count.
    target = (
        await db.execute(
            select(TrainingCycle).where(
                TrainingCycle.id == target_id).with_for_update()
        )
    ).scalar_one_or_none()
    if target is None:
        raise CycleAppendError(404, "Cycle not found")

    source = await get_cycle_by_id(db, source_id)
    if source is None:
        raise CycleAppendError(
            404, "The cycle you want to append no longer exists.")

    offset = target.day_count
    new_total = offset + source.day_count
    if new_total > MAX_CYCLE_DAYS:
        raise CycleAppendError(
            400,
            f"That would make “{target.name}” {new_total} days long "
            f"(the maximum is {MAX_CYCLE_DAYS}).",
        )

    # Only days inside the source's current length — days hidden by an earlier
    # "remove 30 days" are not part of the cycle anymore.
    source_workouts = (
        (
            await db.execute(
                select(Workout)
                .where(
                    Workout.cycle_id == source_id,
                    Workout.day_number.isnot(None),
                    Workout.day_number >= 1,
                    Workout.day_number <= source.day_count,
                )
                .order_by(Workout.day_number)
            )
        )
        .scalars()
        .all()
    )
    if not source_workouts:
        raise CycleAppendError(
            400, f"“{source.name}” has no programmed days to copy yet.")

    # Workouts left behind on hidden days of the target (after "remove 30 days")
    # sit exactly in the range we are about to fill and would break the
    # one-workout-per-day rule. They are invisible today, so they are replaced.
    await db.execute(
        sa_delete(Workout).where(
            Workout.cycle_id == target_id,
            Workout.day_number > offset,
            Workout.day_number <= new_total,
        )
    )

    for w in source_workouts:
        db.add(
            Workout(
                cycle_id=target_id,
                day_number=offset + w.day_number,
                title=w.title,
                coach_name=w.coach_name,
                sections=copy.deepcopy(w.sections or []),  # independent copy
                created_by_id=created_by_id,
                is_rest_day=w.is_rest_day,
            )
        )

    target.day_count = new_total
    await db.flush()
    await db.refresh(target)
    return target, len(source_workouts), offset + 1, new_total


# ─────────────────────────────────────────────────────────────────────────
# Workouts are identified by (cycle_id, day_number), which is UNIQUE. Moving
# every later day up or down by one in a single UPDATE can hit that rule
# halfway through ("duplicate key"), because Postgres checks row by row. So the
# shift is done in two safe steps: park the rows far away, then bring them back.
_SHIFT_PARK = 1_000_000


class CycleDayError(Exception):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


async def _lock_cycle(db: AsyncSession, cycle_id: int) -> TrainingCycle:
    """Lock the cycle row so two coaches editing days at once run one after the other."""
    cycle = (
        await db.execute(
            select(TrainingCycle).where(
                TrainingCycle.id == cycle_id).with_for_update()
        )
    ).scalar_one_or_none()
    if cycle is None:
        raise CycleDayError(404, "Cycle not found")
    return cycle


async def _shift_days_after(db: AsyncSession, cycle_id: int, after: int, delta: int) -> None:
    """Move every workout with day_number > `after` by `delta` days.
    Logs and comments belong to the workout itself, so they move with it."""
    await db.execute(
        update(Workout)
        .where(Workout.cycle_id == cycle_id, Workout.day_number > after)
        .values(day_number=Workout.day_number + _SHIFT_PARK)
    )
    await db.execute(
        update(Workout)
        .where(Workout.cycle_id == cycle_id, Workout.day_number >= _SHIFT_PARK)
        .values(day_number=Workout.day_number - _SHIFT_PARK + delta)
    )


async def insert_day_after(db: AsyncSession, cycle_id: int, day_number: int) -> TrainingCycle:
    """Add an empty day right after `day_number`; every later day moves up by one."""
    cycle = await _lock_cycle(db, cycle_id)
    if not 1 <= day_number <= cycle.day_count:
        raise CycleDayError(
            400, f"Day {day_number} is not part of this cycle.")
    if cycle.day_count + 1 > MAX_CYCLE_DAYS:
        raise CycleDayError(
            400, f"A cycle can have at most {MAX_CYCLE_DAYS} days.")

    await _shift_days_after(db, cycle_id, after=day_number, delta=+1)
    cycle.day_count += 1
    await db.flush()
    await db.refresh(cycle)
    return cycle


async def set_cycle_today(
    db: AsyncSession, cycle_id: int, day_number: int, today: date | None = None
) -> TrainingCycle:
    """Make `day_number` today's workout: shift the cycle's start date so that
    day 1 lands on `today - (day_number - 1)` days.

    For the default cycle this start date is shared by every athlete, so all
    the other days move with it too."""
    cycle = await _lock_cycle(db, cycle_id)
    if not 1 <= day_number <= cycle.day_count:
        raise CycleDayError(400, f"Day {day_number} is not part of this cycle.")
    target_today = today or today_iran()
    cycle.start_date = target_today - timedelta(days=day_number - 1)
    await db.flush()
    await db.refresh(cycle)
    return cycle


async def remove_day(db: AsyncSession, cycle_id: int, day_number: int) -> TrainingCycle:
    """Delete a day (its workout, and the logs/comments on it); every later day
    moves back by one."""
    cycle = await _lock_cycle(db, cycle_id)
    if not 1 <= day_number <= cycle.day_count:
        raise CycleDayError(
            400, f"Day {day_number} is not part of this cycle.")
    if cycle.day_count <= 1:
        raise CycleDayError(400, "A cycle needs at least one day.")

    await db.execute(
        sa_delete(Workout).where(Workout.cycle_id ==
                                 cycle_id, Workout.day_number == day_number)
    )
    await _shift_days_after(db, cycle_id, after=day_number, delta=-1)
    cycle.day_count -= 1
    await db.flush()
    await db.refresh(cycle)
    return cycle
