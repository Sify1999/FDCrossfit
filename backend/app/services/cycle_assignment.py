"""Cycle assignment service — which athlete can see which training cycle."""

from datetime import date, datetime, timezone

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cycle_assignment import CYCLES_TABLE, CycleAssignment
from app.models.training_cycle import TrainingCycle
from app.models.user import User, UserRole
from app.services.notification import notify_cycle_assigned


async def list_assigned_cycle_ids(db: AsyncSession, user_id: int) -> list[int]:
    result = await db.execute(
        select(CycleAssignment.cycle_id)
        .where(CycleAssignment.user_id == user_id)
        .order_by(CycleAssignment.cycle_id)
    )
    return list(result.scalars().all())


async def list_user_assignments(db: AsyncSession, user_id: int) -> list[dict]:
    """Every cycle assigned to this athlete, with its per-athlete start date."""
    result = await db.execute(
        select(CycleAssignment.cycle_id, CycleAssignment.start_date)
        .where(CycleAssignment.user_id == user_id)
        .order_by(CycleAssignment.cycle_id)
    )
    return [{"cycle_id": row.cycle_id, "start_date": row.start_date} for row in result.all()]


async def cycle_exists(db: AsyncSession, cycle_id: int) -> bool:
    result = await db.execute(
        text(f"SELECT 1 FROM {CYCLES_TABLE} WHERE id = :id").bindparams(id=cycle_id)
    )
    return result.first() is not None


async def assign_cycle(
    db: AsyncSession,
    user_id: int,
    cycle_id: int,
    assigned_by_id: int | None,
    start_date: date | None = None,
) -> None:
    """Idempotent. Assigning again with a new start date updates the existing
    assignment. Only a NEW assignment notifies the athlete."""
    existing = (
        await db.execute(
            select(CycleAssignment.id).where(
                CycleAssignment.user_id == user_id, CycleAssignment.cycle_id == cycle_id
            )
        )
    ).scalar_one_or_none()

    values: dict = {
        "user_id": user_id,
        "cycle_id": cycle_id,
        "assigned_by_id": assigned_by_id,
        "start_date": start_date,
    }
    stmt = pg_insert(CycleAssignment).values(**values)
    update_set: dict = {"assigned_by_id": assigned_by_id, "updated_at": datetime.now(timezone.utc)}
    if start_date is not None:
        update_set["start_date"] = start_date
    stmt = stmt.on_conflict_do_update(
        constraint="uq_cycle_assignment_user_cycle", set_=update_set
    )
    await db.execute(stmt)
    await db.flush()
    if existing is None:
        await notify_cycle_assigned(db, user_id, cycle_id, assigned_by_id)


async def unassign_cycle(db: AsyncSession, user_id: int, cycle_id: int) -> None:
    await db.execute(
        delete(CycleAssignment).where(
            CycleAssignment.user_id == user_id, CycleAssignment.cycle_id == cycle_id
        )
    )
    await db.flush()


async def list_cycles_for_user(db: AsyncSession, user: User) -> list[dict]:
    """Coaches/admins: every cycle. Members: the default cycle plus the
    ones assigned to them.

    `start_date` is the date day 1 falls on FOR THIS USER: the cycle's own
    start date for the default cycle (shared by everyone) and for coaches,
    or the athlete's assignment start date for an assigned cycle."""
    if user.role in (UserRole.coach, UserRole.admin):
        stmt = text(
            f"SELECT id, name, day_count, is_default, start_date, created_at, updated_at "
            f"FROM {CYCLES_TABLE} ORDER BY id DESC"
        )
    else:
        stmt = text(
            f"SELECT c.id, c.name, c.day_count, c.is_default, "
            f"       CASE WHEN c.is_default THEN c.start_date "
            f"            ELSE COALESCE(a.start_date, c.start_date) END AS start_date, "
            f"       c.created_at, c.updated_at "
            f"FROM {CYCLES_TABLE} c "
            f"LEFT JOIN cycle_assignments a "
            f"       ON a.cycle_id = c.id AND a.user_id = :uid "
            f"WHERE c.is_default OR a.id IS NOT NULL "
            f"ORDER BY c.id DESC"
        ).bindparams(uid=user.id)
    result = await db.execute(stmt)
    return [dict(row._mapping) for row in result.all()]


async def resolve_cycle_start_date(db: AsyncSession, user: User, cycle: TrainingCycle) -> date:
    """The start date day 1 falls on for this user in this cycle."""
    if cycle.is_default or user.role in (UserRole.coach, UserRole.admin):
        return cycle.start_date
    result = await db.execute(
        select(CycleAssignment.start_date).where(
            CycleAssignment.user_id == user.id, CycleAssignment.cycle_id == cycle.id
        )
    )
    assigned_start = result.scalar_one_or_none()
    return assigned_start or cycle.start_date


async def user_can_view_cycle(db: AsyncSession, user: User, cycle_id: int) -> bool:
    """Coaches/admins: always. Members: the default cycle or an assigned one."""
    if user.role in (UserRole.coach, UserRole.admin):
        return True
    is_default = await db.execute(
        text(f"SELECT 1 FROM {CYCLES_TABLE} WHERE id = :id AND is_default").bindparams(id=cycle_id)
    )
    if is_default.first() is not None:
        return True
    result = await db.execute(
        select(CycleAssignment.id).where(
            CycleAssignment.user_id == user.id, CycleAssignment.cycle_id == cycle_id
        )
    )
    return result.first() is not None
