from datetime import date as date_type

from sqlalchemy import Date, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.base_mixin import TimestampMixin

# ⚠ The ONLY assumption in this feature: the table your cycles live in.
# Change this one constant if yours is named differently (check your cycle model's __tablename__).
CYCLES_TABLE = "training_cycles"


class CycleAssignment(Base, TimestampMixin):
    """Gives one athlete access to one training cycle."""

    __tablename__ = "cycle_assignments"
    __table_args__ = (
        UniqueConstraint("user_id", "cycle_id", name="uq_cycle_assignment_user_cycle"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    cycle_id: Mapped[int] = mapped_column(
        Integer, ForeignKey(f"{CYCLES_TABLE}.id", ondelete="CASCADE"), nullable=False, index=True
    )
    assigned_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # Gregorian date of day 1 for THIS athlete. Different athletes assigned
    # the same cycle can start on different dates.
    start_date: Mapped[date_type | None] = mapped_column(Date, nullable=True)

    def __repr__(self) -> str:
        return f"<CycleAssignment user_id={self.user_id} cycle_id={self.cycle_id}>"