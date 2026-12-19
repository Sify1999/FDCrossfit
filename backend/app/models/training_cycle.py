from datetime import date as date_type

from sqlalchemy import Boolean, Date, ForeignKey, Index, Integer, String, false, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.base_mixin import TimestampMixin


class TrainingCycle(Base, TimestampMixin):
    __tablename__ = "training_cycles"
    __table_args__ = (
        # At most ONE row can have is_default = true.
        Index(
            "uq_training_cycles_single_default",
            "is_default",
            unique=True,
            postgresql_where=text("is_default"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    day_count: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # Calendar date (Gregorian) of day 1. For the default cycle this is shared
    # by every athlete; for other cycles it is the fallback for coaches and
    # for assignments that have no start date of their own.
    start_date: Mapped[date_type] = mapped_column(Date, nullable=False)
    # The general cycle every athlete sees without being assigned.
    is_default: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )
    created_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    def __repr__(self) -> str:
        return f"<TrainingCycle id={self.id} name={self.name} default={self.is_default}>"
