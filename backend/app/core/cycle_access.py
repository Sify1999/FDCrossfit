"""Router-level guards so members only reach cycles they are allowed to see."""

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import bearer_scheme, get_current_user
from app.db.session import get_db
from app.models.user import UserRole
from app.services.cycle_assignment import user_can_view_cycle
from app.services.workout import get_workout_by_id


async def guard_cycles(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Login required. Members: only their own cycles, never the full list."""
    user = await get_current_user(credentials, db)
    if user.role in (UserRole.coach, UserRole.admin):
        return
    raw = request.path_params.get("cycle_id")
    if raw is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Coaches and admins only")
    if str(raw).isdigit() and not await user_can_view_cycle(db, user, int(raw)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")


async def guard_workout_writes(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Block saving logs or comments on a cycle the member can't see."""
    raw = str(request.path_params.get("workout_id", ""))
    if request.method == "GET" or not raw.isdigit():
        return
    user = await get_current_user(credentials, db)
    workout = await get_workout_by_id(db, int(raw))
    if workout and workout.cycle_id and not await user_can_view_cycle(db, user, workout.cycle_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workout not found")
