"""Cycle assignment service — which athlete can see which training cycle."""

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cycle_assignment import CYCLES_TABLE, CycleAssignment
from app.models.user import User, UserRole


async def list_assigned_cycle_ids(db: AsyncSession, user_id: int) -> list[int]:
    result = await db.execute(
        select(CycleAssignment.cycle_id)
        .where(CycleAssignment.user_id == user_id)
        .order_by(CycleAssignment.cycle_id)
    )
    return list(result.scalars().all())


async def cycle_exists(db: AsyncSession, cycle_id: int) -> bool:
    result = await db.execute(
        text(f"SELECT 1 FROM {CYCLES_TABLE} WHERE id = :id").bindparams(id=cycle_id)
    )
    return result.first() is not None


async def assign_cycle(
    db: AsyncSession, user_id: int, cycle_id: int, assigned_by_id: int | None
) -> None:
    """Idempotent: assigning twice (or two coaches at once) is harmless."""
    await db.execute(
        pg_insert(CycleAssignment)
        .values(user_id=user_id, cycle_id=cycle_id, assigned_by_id=assigned_by_id)
        .on_conflict_do_nothing(constraint="uq_cycle_assignment_user_cycle")
    )
    await db.flush()


async def unassign_cycle(db: AsyncSession, user_id: int, cycle_id: int) -> None:
    await db.execute(
        delete(CycleAssignment).where(
            CycleAssignment.user_id == user_id, CycleAssignment.cycle_id == cycle_id
        )
    )
    await db.flush()


async def list_cycles_for_user(db: AsyncSession, user: User) -> list[dict]:
    """Coaches/admins: every cycle. Members: only the ones assigned to them."""
    if user.role in (UserRole.coach, UserRole.admin):
        stmt = text(
            f"SELECT id, name, day_count, created_at, updated_at FROM {CYCLES_TABLE} ORDER BY id DESC"
        )
    else:
        stmt = text(
            f"SELECT c.id, c.name, c.day_count, c.created_at, c.updated_at "
            f"FROM {CYCLES_TABLE} c "
            f"JOIN cycle_assignments a ON a.cycle_id = c.id "
            f"WHERE a.user_id = :uid ORDER BY c.id DESC"
        ).bindparams(uid=user.id)
    result = await db.execute(stmt)
    return [dict(row._mapping) for row in result.all()]


async def user_can_view_cycle(db: AsyncSession, user: User, cycle_id: int) -> bool:
    """Use this to guard your existing /cycles/{id}/... endpoints for members."""
    if user.role in (UserRole.coach, UserRole.admin):
        return True
    result = await db.execute(
        select(CycleAssignment.id).where(
            CycleAssignment.user_id == user.id, CycleAssignment.cycle_id == cycle_id
        )
    )
    return result.first() is not None