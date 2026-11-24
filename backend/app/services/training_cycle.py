"""Training Cycle service — CRUD for training cycles."""

from sqlalchemy import select, delete as sa_delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.training_cycle import TrainingCycle
from app.models.workout import Workout
from app.schemas.training_cycle import TrainingCycleCreate, TrainingCycleUpdate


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
        created_by_id=created_by_id,
    )
    db.add(cycle)
    await db.flush()
    await db.refresh(cycle)
    return cycle


async def update_cycle(
    db: AsyncSession, cycle_id: int, data: TrainingCycleUpdate
) -> TrainingCycle | None:
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        return None
    if data.name is not None:
        cycle.name = data.name
    if data.day_count is not None:
        cycle.day_count = data.day_count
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
) -> Workout:
    workout = await get_cycle_workout_by_day(db, cycle_id, day_number)
    if workout is None:
        workout = Workout(
            cycle_id=cycle_id,
            day_number=day_number,
            title=title,
            coach_name=coach_name,
            sections=sections,
            created_by_id=created_by_id,
        )
        db.add(workout)
    else:
        workout.title = title
        workout.coach_name = coach_name
        workout.sections = sections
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