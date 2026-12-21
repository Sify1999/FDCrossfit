from datetime import date as date_type

from sqlalchemy import Date, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy import Boolean, Date, ForeignKey, Integer, String, UniqueConstraint, false

from app.db.base import Base
from app.models.base_mixin import TimestampMixin


class Workout(Base, TimestampMixin):
    __tablename__ = "workouts"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    # Calendar date — kept nullable for backward compat with the old home view.
    # New cycle-based workouts may leave this null.
    date: Mapped[date_type | None] = mapped_column(
        Date, nullable=True, index=True)
    # ── Cycle fields ────────────────────────────────────────────────────
    # When a workout belongs to a training cycle, day_number replaces date
    # as the position identifier (Day 1, Day 2, …).
    cycle_id: Mapped[int | None] = mapped_column(
        ForeignKey("training_cycles.id", ondelete="CASCADE"), nullable=True, index=True
    )
    day_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # ────────────────────────────────────────────────────────────────────
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    coach_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Sections (warmup/wod/etc) are flexible per-workout, so JSONB beats a
    # separate child table here — you're not querying inside sections.
    sections: Mapped[list[dict]] = mapped_column(
        JSONB, default=list, server_default="[]")
    is_rest_day: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )
    created_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    __table_args__ = (
        # One workout per day per cycle.
        UniqueConstraint("cycle_id", "day_number",
                         name="uq_workout_cycle_day"),
    )

    def __repr__(self) -> str:
        if self.cycle_id and self.day_number:
            return f"<Workout id={self.id} cycle={self.cycle_id} day={self.day_number} title={self.title}>"
        return f"<Workout id={self.id} date={self.date} title={self.title}>"
