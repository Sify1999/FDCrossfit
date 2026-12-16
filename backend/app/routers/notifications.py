"""Each user's own inbox. Every query is scoped to the logged-in user."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.notification import Notification
from app.models.user import User
from app.schemas.notification import NotificationList, NotificationRead

router = APIRouter(prefix="/notifications", tags=["notifications"])

LIST_LIMIT = 100
KEEP_READ_DAYS = 30


@router.get("", response_model=NotificationList)
async def list_mine(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationList:
    cutoff = datetime.now(timezone.utc) - timedelta(days=KEEP_READ_DAYS)
    await db.execute(  # read notifications older than 30 days tidy themselves away
        delete(Notification).where(
            Notification.user_id == current_user.id, Notification.is_read.is_(True),
            Notification.created_at < cutoff,
        )
    )
    rows = (await db.execute(
        select(Notification).where(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc(), Notification.id.desc()).limit(LIST_LIMIT)
    )).scalars().all()
    unread = (await db.execute(
        select(func.count()).select_from(Notification)
        .where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
    )).scalar_one()
    return NotificationList(items=[NotificationRead.model_validate(r) for r in rows], unread_count=unread)


@router.put("/read-all", status_code=status.HTTP_204_NO_CONTENT)
async def read_all(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    await db.execute(
        update(Notification)
        .where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )


@router.put("/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def read_one(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    await db.execute(
        update(Notification)
        .where(Notification.id == notification_id, Notification.user_id == current_user.id)
        .values(is_read=True)
    )


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def clear_all(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)) -> None:
    await db.execute(delete(Notification).where(Notification.user_id == current_user.id))