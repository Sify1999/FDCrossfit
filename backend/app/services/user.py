"""
User service — business logic for user creation and retrieval.

TODO: Add gym-specific service methods:
      - create_lead: handle visitor lead capture
      - create_booking: handle free trial session bookings
      - create_member: upgrade user to member with plan selection
      - purchase_subscription: handle subscription/payment flow
"""

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.models.user import User, UserRole
from app.schemas.user import UserCreate


async def create_user(db: AsyncSession, data: UserCreate) -> User:
    """Create a new user with hashed password."""
    user = User(
        email=data.email,
        username=data.username,
        hashed_password=hash_password(data.password),
        full_name=data.full_name,
        phone=data.phone,
    )
    db.add(user)
    await db.flush()
    await db.refresh(user)
    return user


async def get_user_by_email(db: AsyncSession, email: str) -> User | None:
    """Case-insensitive lookup by email."""
    result = await db.execute(
        select(User).where(func.lower(User.email) == func.lower(email))
    )
    return result.scalar_one_or_none()


async def get_user_by_username(db: AsyncSession, username: str) -> User | None:
    """Case-insensitive lookup by username."""
    result = await db.execute(
        select(User).where(func.lower(User.username) == func.lower(username))
    )
    return result.scalar_one_or_none()


async def get_user_by_identifier(db: AsyncSession, identifier: str) -> User | None:
    """Look up a user by either email or username — used at login, where
    the person can type either into the same field. We treat anything
    containing "@" as an email attempt; everything else as a username."""
    identifier = identifier.strip()
    if "@" in identifier:
        return await get_user_by_email(db, identifier)
    return await get_user_by_username(db, identifier)


async def get_user_by_id(db: AsyncSession, user_id: int) -> User | None:
    """Look up a user by ID."""
    result = await db.execute(select(User).where(User.id == user_id))
    return result.scalar_one_or_none()


# REPLACE list_members in backend/app/services/user.py with this
# (also change the import to: from app.models.user import User, UserRole)

ROLE_KEYWORDS: dict[str, UserRole] = {
    "member": UserRole.member,
    "members": UserRole.member,
    "coach": UserRole.coach,
    "coaches": UserRole.coach,
    "admin": UserRole.admin,
    "admins": UserRole.admin,
}


def _parse_search(search: str | None) -> tuple[UserRole | None, str]:
    """'coach' -> (coach, ''); 'coach ali' -> (coach, 'ali'); 'ali' -> (None, 'ali')."""
    role: UserRole | None = None
    rest: list[str] = []
    for token in (search or "").split():
        keyword_role = ROLE_KEYWORDS.get(token.lower())
        if keyword_role is not None and role is None:
            role = keyword_role
        else:
            rest.append(token)
    return role, " ".join(rest)


async def list_members(
    db: AsyncSession, search: str | None = None, role: UserRole | None = None
) -> list[User]:
    """List users, filtered by role keyword / explicit role and a text match on
    username, email, full name or phone. An explicit `role` wins over a typed keyword."""
    keyword_role, text_query = _parse_search(search)
    effective_role = role or keyword_role

    stmt = select(User).order_by(User.username)
    if effective_role is not None:
        stmt = stmt.where(User.role == effective_role)

    if text_query:
        escaped = text_query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(pattern, escape="\\"),
                User.email.ilike(pattern, escape="\\"),
                User.full_name.ilike(pattern, escape="\\"),
                User.phone.ilike(pattern, escape="\\"),
            )
        )

    result = await db.execute(stmt)
    return list(result.scalars().all())