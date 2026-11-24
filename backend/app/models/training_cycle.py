from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.base_mixin import TimestampMixin


class TrainingCycle(Base, TimestampMixin):
    __tablename__ = "training_cycles"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Default 30 days; coach can extend via the "+30 Days" button.
    day_count: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    created_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    def __repr__(self) -> str:
        return f"<TrainingCycle id={self.id} name={self.name} day_count={self.day_count}>"