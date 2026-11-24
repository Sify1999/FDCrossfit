"""Training Cycle API — create, list, update, delete cycles and their daily workouts."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_coach
from app.db.session import get_db
from app.models.user import User
from app.schemas.training_cycle import TrainingCycleCreate, TrainingCycleRead, TrainingCycleUpdate
from app.schemas.workout import CycleWorkoutUpsert, WorkoutRead
from app.services.training_cycle import (
    create_cycle,
    delete_cycle,
    delete_cycle_workout,
    get_cycle_by_id,
    list_cycle_workouts,
    list_cycles,
    update_cycle,
    upsert_cycle_workout,
)

router = APIRouter(prefix="/cycles", tags=["training-cycles"])


# ─── Cycle CRUD ──────────────────────────────────────────────────────────


@router.get("", response_model=list[TrainingCycleRead])
async def get_cycles(
    db: AsyncSession = Depends(get_db),
) -> list[TrainingCycleRead]:
    """List all training cycles (anyone logged in can view)."""
    cycles = await list_cycles(db)
    return [TrainingCycleRead.model_validate(c) for c in cycles]


@router.post("", response_model=TrainingCycleRead, status_code=status.HTTP_201_CREATED)
async def create_new_cycle(
    data: TrainingCycleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    """Coach/admin only — create a new training cycle (defaults to 30 days)."""
    cycle = await create_cycle(db, data, created_by_id=current_user.id)
    return TrainingCycleRead.model_validate(cycle)


@router.get("/{cycle_id}", response_model=TrainingCycleRead)
async def get_cycle(
    cycle_id: int,
    db: AsyncSession = Depends(get_db),
) -> TrainingCycleRead:
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    return TrainingCycleRead.model_validate(cycle)


@router.put("/{cycle_id}", response_model=TrainingCycleRead)
async def update_existing_cycle(
    cycle_id: int,
    data: TrainingCycleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    cycle = await update_cycle(db, cycle_id, data)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    return TrainingCycleRead.model_validate(cycle)


@router.delete("/{cycle_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_existing_cycle(
    cycle_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> None:
    deleted = await delete_cycle(db, cycle_id)
    if not deleted:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")


# ─── Cycle Day Workouts ──────────────────────────────────────────────────


@router.get("/{cycle_id}/workouts", response_model=list[WorkoutRead])
async def get_cycle_workouts(
    cycle_id: int,
    day_from: int = 1,
    day_to: int = 30,
    db: AsyncSession = Depends(get_db),
) -> list[WorkoutRead]:
    """Fetch workouts for days in a cycle range. Defaults to days 1–30."""
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    if day_from < 1 or day_to < day_from:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid day range")
    workouts = await list_cycle_workouts(db, cycle_id, day_from, day_to)
    return [WorkoutRead.model_validate(w) for w in workouts]


@router.put("/{cycle_id}/days/{day_number}", response_model=WorkoutRead)
async def upsert_cycle_day_workout(
    cycle_id: int,
    day_number: int,
    data: CycleWorkoutUpsert,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> WorkoutRead:
    """Coach/admin only — create or replace a workout for a specific day in a cycle."""
    if day_number < 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "day_number must be >= 1")
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    sections_dump = [s.model_dump() for s in data.sections]
    workout = await upsert_cycle_workout(
        db, cycle_id, day_number, data.title, data.coach_name, sections_dump, created_by_id=current_user.id
    )
    return WorkoutRead.model_validate(workout)


@router.delete("/{cycle_id}/days/{day_number}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_cycle_day_workout(
    cycle_id: int,
    day_number: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> None:
    deleted = await delete_cycle_workout(db, cycle_id, day_number)
    if not deleted:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No workout for this day in this cycle")