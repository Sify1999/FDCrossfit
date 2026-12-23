from fastapi import APIRouter, Depends, HTTPException, Query, status
import re
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user, require_coach
from app.db.session import get_db
from app.models.user import User, UserRole
from app.schemas.user import RoleUpdate, UserPublic, UserRead
from app.services.message import check_lookup_rate, record_lookup
from app.services.user import get_user_by_id, get_user_by_username, list_members

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/lookup", response_model=UserPublic)
async def lookup_user(
    identifier: str = Query(min_length=1, max_length=255, description="Numeric user ID or exact username"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> UserPublic:
    """Minimal identity lookup for the new-conversation modal. Accepts a
    numeric user ID or an exact username (case-insensitive). Rate-limited
    to prevent enumeration."""
    err = check_lookup_rate(current_user.id)
    if err:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, err)

    record_lookup(current_user.id)

    if re.fullmatch(r"\d+", identifier):
        user = await get_user_by_id(db, int(identifier))
    else:
        user = await get_user_by_username(db, identifier)

    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")

    return UserPublic.model_validate(user)


@router.get("/me", response_model=UserRead)
async def read_current_user(current_user: User = Depends(get_current_user)) -> UserRead:
    return UserRead.model_validate(current_user)


@router.get("", response_model=list[UserRead])
async def list_athletes(
    q: str | None = Query(
        default=None,
        description="Search by username, email, name or phone. The words coach / admin / member "
        "(also plural) filter by role instead.",
    ),
    role: UserRole | None = Query(default=None, description="Explicit role filter"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> list[UserRead]:
    """Coach/admin only — backs the athlete roster in the dashboard."""
    members = await list_members(db, search=q, role=role)
    return [UserRead.model_validate(m) for m in members]


@router.patch("/{user_id}/role", response_model=UserRead)
async def change_role(
    user_id: int,
    data: RoleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> UserRead:
    """Coach/admin only.

    - Admins can set any role (member / coach / admin).
    - Coaches can only switch non-admins between member and coach.
    - Nobody can change their own role (so the last admin can't lock everyone out).
    """
    target = await get_user_by_id(db, user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Athlete not found")

    if target.id == current_user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't change your own role")

    new_role = UserRole(data.role)
    if current_user.role != UserRole.admin:
        if target.role == UserRole.admin:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only admins can change an admin's role")
        if new_role == UserRole.admin:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only admins can promote to admin")

    if target.role != new_role:
        target.role = new_role
        await db.flush()
        await db.refresh(target)
    return UserRead.model_validate(target)