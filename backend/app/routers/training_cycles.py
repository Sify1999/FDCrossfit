"""Training Cycle API — create, list, update, delete cycles and their daily workouts."""

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from app.models.workout import Workout
from app.models.workout_log import WorkoutLog
from app.services.notification import notify_cycle_default
from app.core.dependencies import get_current_user, require_coach
from app.db.session import get_db
from app.models.user import User
from app.schemas.training_cycle import (
    AppendCycleResult,
    SetTodayRequest,
    TrainingCycleCreate,
    TrainingCycleRead,
    TrainingCycleUpdate,
)
from app.services.cycle_assignment import resolve_cycle_start_date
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
    clear_default_cycle,
    set_default_cycle,
    append_cycle,
    CycleAppendError,
    insert_day_after, remove_day, set_cycle_today, CycleDayError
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
    current_user: User = Depends(get_current_user),
) -> TrainingCycleRead:
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    read = TrainingCycleRead.model_validate(cycle)
    read.start_date = await resolve_cycle_start_date(db, current_user, cycle)
    return read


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


@router.put("/{cycle_id}/default", response_model=TrainingCycleRead)
async def make_cycle_default(
    cycle_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    """Coach/admin only — make this the default cycle for every athlete."""
    try:
        cycle = await set_default_cycle(db, cycle_id)
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "The default cycle was just changed by someone else. Please try again.",
        )
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    await notify_cycle_default(db, cycle, current_user)
    return TrainingCycleRead.model_validate(cycle)


@router.delete("/{cycle_id}/default", response_model=TrainingCycleRead)
async def remove_cycle_default(
    cycle_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    """Coach/admin only — this cycle stops being the default."""
    cycle = await clear_default_cycle(db, cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    return TrainingCycleRead.model_validate(cycle)


@router.post("/{cycle_id}/append/{source_id}", response_model=AppendCycleResult)
async def append_cycle_endpoint(
    cycle_id: int,
    source_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> AppendCycleResult:
    """Coach/admin only — copy cycle `source_id` to the end of cycle `cycle_id`."""
    try:
        target, copied, first_day, last_day = await append_cycle(
            db, cycle_id, source_id, created_by_id=current_user.id
        )
    except CycleAppendError as exc:
        raise HTTPException(exc.status_code, exc.message)
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "The cycle was changed by someone else at the same time. Please try again.",
        )
    return AppendCycleResult(
        cycle=TrainingCycleRead.model_validate(target),
        copied_workouts=copied,
        first_new_day=first_day,
        last_new_day=last_day,
    )


# ─── Cycle Day Workouts ──────────────────────────────────────────────────
@router.get("/{cycle_id}/programmed-days")
async def get_programmed_days(cycle_id: int, db: AsyncSession = Depends(get_db)) -> dict:
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    rows = await db.execute(
        select(Workout.day_number)
        .where(Workout.cycle_id == cycle_id, Workout.day_number >= 1, Workout.day_number <= cycle.day_count)
        .order_by(Workout.day_number)
    )
    return {"days": list(rows.scalars().all())}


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
    if day_to - day_from > 400:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Range too large")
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
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "day_number must be >= 1")
    cycle = await get_cycle_by_id(db, cycle_id)
    if cycle is None:
        if day_number > cycle.day_count:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That day is outside this cycle.")
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    sections_dump = [s.model_dump() for s in data.sections]
    workout = await upsert_cycle_workout(
        db, cycle_id, day_number, data.title, data.coach_name, sections_dump, created_by_id=current_user.id , is_rest_day=data.is_rest_day,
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
        raise HTTPException(status.HTTP_404_NOT_FOUND,
                            "No workout for this day in this cycle")


@router.post("/{cycle_id}/days/{day_number}/insert-after", response_model=TrainingCycleRead)
async def insert_day_endpoint(
    cycle_id: int,
    day_number: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    """Coach/admin only — add an empty day after `day_number`."""
    try:
        cycle = await insert_day_after(db, cycle_id, day_number)
    except CycleDayError as exc:
        raise HTTPException(exc.status_code, exc.message)
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "The cycle was changed by someone else at the same time. Please try again.",
        )
    return TrainingCycleRead.model_validate(cycle)


@router.post("/{cycle_id}/days/{day_number}/set-today", response_model=TrainingCycleRead)
async def set_day_as_today_endpoint(
    cycle_id: int,
    day_number: int,
    data: SetTodayRequest | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    """Coach/admin only — make this day today's workout. The cycle's start
    date shifts so every day gets its new date. For the default cycle this
    applies to every athlete."""
    try:
        cycle = await set_cycle_today(
            db, cycle_id, day_number, today=data.today if data else None
        )
    except CycleDayError as exc:
        raise HTTPException(exc.status_code, exc.message)
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "The cycle was changed by someone else at the same time. Please try again.",
        )
    return TrainingCycleRead.model_validate(cycle)


@router.post("/{cycle_id}/days/{day_number}/remove-day", response_model=TrainingCycleRead)
async def remove_day_endpoint(
    cycle_id: int,
    day_number: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> TrainingCycleRead:
    """Coach/admin only — delete the day itself and shift later days back."""
    try:
        cycle = await remove_day(db, cycle_id, day_number)
    except CycleDayError as exc:
        raise HTTPException(exc.status_code, exc.message)
    except IntegrityError:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "The cycle was changed by someone else at the same time. Please try again.",
        )
    return TrainingCycleRead.model_validate(cycle)

# ─── Cycle Athletes ──────────────────────────────────────────────────────


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/{cycle_id}/athletes", response_model=list[dict])
async def get_cycle_athletes(
    cycle_id: int,
    search: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> list[dict]:
    """Everyone who logged at least one workout of this cycle (members, and
    coaches/admins who logged their own), with how many days they logged.
    Optional `search` matches username, full name or email."""
    if await get_cycle_by_id(db, cycle_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")

    # Select plain columns (not the User entity) so the heavy `comments`
    # relationship is never eager-loaded for every row.
    stmt = (
        select(
            User.id,
            User.username,
            User.full_name,
            User.email,
            func.count(WorkoutLog.id).label("log_count"),
            func.max(WorkoutLog.updated_at).label("last_logged_at"),
        )
        .join(WorkoutLog, WorkoutLog.user_id == User.id)
        .join(Workout, Workout.id == WorkoutLog.workout_id)
        .where(Workout.cycle_id == cycle_id)
        .group_by(User.id, User.username, User.full_name, User.email)
        .order_by(User.username)
    )

    q = (search or "").strip()
    if q:
        pattern = f"%{_escape_like(q)}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(pattern, escape="\\"),
                User.full_name.ilike(pattern, escape="\\"),
                User.email.ilike(pattern, escape="\\"),
            )
        )

    rows = (await db.execute(stmt)).all()
    return [
        {
            "id": r.id,
            "username": r.username,
            "full_name": r.full_name,
            "email": r.email,
            "log_count": r.log_count,
            "last_logged_at": r.last_logged_at.isoformat() if r.last_logged_at else None,
        }
        for r in rows
    ]


@router.get("/{cycle_id}/athletes/{user_id}/logs", response_model=list[dict])
async def get_cycle_athlete_logs(
    cycle_id: int,
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> list[dict]:
    """Every day of this cycle the athlete logged (days without a log are
    skipped). Each entry also carries the workout's sections so the viewer
    knows each section's format, score target and ranking direction."""
    if await get_cycle_by_id(db, cycle_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")

    athlete_id = (await db.execute(select(User.id).where(User.id == user_id))).scalar_one_or_none()
    if athlete_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Athlete not found")

    stmt = (
        select(Workout, WorkoutLog)
        .join(
            WorkoutLog,
            and_(WorkoutLog.workout_id == Workout.id,
                 WorkoutLog.user_id == user_id),
        )
        .where(Workout.cycle_id == cycle_id, Workout.day_number.isnot(None))
        .order_by(Workout.day_number)
    )
    rows = (await db.execute(stmt)).all()

    return [
        {
            "day_number": workout.day_number,
            "workout_id": workout.id,
            "workout_title": workout.title,
            "sections": workout.sections or [],
            "log": {
                "log_data": log.log_data or [],
                "updated_at": log.updated_at.isoformat() if log.updated_at else None,
            },
        }
        for workout, log in rows
    ]
