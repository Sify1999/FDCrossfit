"""Cycle assignment service — which athlete can see which training cycle."""

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cycle_assignment import CYCLES_TABLE, CycleAssignment
from app.models.user import User, UserRole
from app.services.notification import notify_cycle_assigned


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
    """Idempotent. Only a NEW assignment notifies the athlete."""
    result = await db.execute(
        pg_insert(CycleAssignment)
        .values(user_id=user_id, cycle_id=cycle_id, assigned_by_id=assigned_by_id)
        .on_conflict_do_nothing(constraint="uq_cycle_assignment_user_cycle")
    )
    await db.flush()
    if result.rowcount == 1:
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
    ones assigned to them."""
    if user.role in (UserRole.coach, UserRole.admin):
        stmt = text(
            f"SELECT id, name, day_count, is_default, created_at, updated_at "
            f"FROM {CYCLES_TABLE} ORDER BY id DESC"
        )
    else:
        stmt = text(
            f"SELECT c.id, c.name, c.day_count, c.is_default, c.created_at, c.updated_at "
            f"FROM {CYCLES_TABLE} c "
            f"WHERE c.is_default "
            f"   OR EXISTS (SELECT 1 FROM cycle_assignments a "
            f"              WHERE a.cycle_id = c.id AND a.user_id = :uid) "
            f"ORDER BY c.id DESC"
        ).bindparams(uid=user.id)
    result = await db.execute(stmt)
    return [dict(row._mapping) for row in result.all()]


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