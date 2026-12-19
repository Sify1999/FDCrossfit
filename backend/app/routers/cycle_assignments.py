"""Cycle assignments — coaches/admins give athletes access to training cycles."""

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user, require_coach
from app.db.session import get_db
from app.models.user import User, UserRole
from app.schemas.cycle_assignment import (
    AssignedCycleInfo,
    AssignedCycleRead,
    CycleAssignRequest,
    UserCycleIds,
)
from app.services.cycle_assignment import (
    assign_cycle,
    cycle_exists,
    list_assigned_cycle_ids,
    list_cycles_for_user,
    list_user_assignments,
    unassign_cycle,
)
from app.services.user import get_user_by_id

router = APIRouter(prefix="/cycle-assignments", tags=["cycle-assignments"])


async def _user_cycle_ids(db: AsyncSession, user_id: int) -> UserCycleIds:
    return UserCycleIds(
        cycle_ids=await list_assigned_cycle_ids(db, user_id),
        assignments=[
            AssignedCycleInfo(cycle_id=a["cycle_id"], start_date=a["start_date"])
            for a in await list_user_assignments(db, user_id)
        ],
    )


@router.get("/mine", response_model=list[AssignedCycleRead])
async def my_cycles(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[AssignedCycleRead]:
    """The cycles the logged-in user may see (all for coach/admin, assigned for members)."""
    rows = await list_cycles_for_user(db, current_user)
    return [AssignedCycleRead(**r) for r in rows]


@router.get("/user/{user_id}", response_model=UserCycleIds)
async def athlete_cycle_ids(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> UserCycleIds:
    if await get_user_by_id(db, user_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Athlete not found")
    return await _user_cycle_ids(db, user_id)


@router.put("/user/{user_id}/{cycle_id}", response_model=UserCycleIds)
async def assign_cycle_endpoint(
    user_id: int,
    cycle_id: int,
    data: CycleAssignRequest | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> UserCycleIds:
    athlete = await get_user_by_id(db, user_id)
    if athlete is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Athlete not found")
    if athlete.role != UserRole.member:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Coaches and admins already see every cycle"
        )
    if not await cycle_exists(db, cycle_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")
    start_date = data.start_date if data else None
    await assign_cycle(db, user_id, cycle_id, current_user.id, start_date=start_date)
    return await _user_cycle_ids(db, user_id)


@router.delete("/user/{user_id}/{cycle_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unassign_cycle_endpoint(
    user_id: int,
    cycle_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> None:
    await unassign_cycle(db, user_id, cycle_id)
