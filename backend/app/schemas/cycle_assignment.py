from datetime import datetime

from pydantic import BaseModel


class AssignedCycleRead(BaseModel):
    """Same shape the frontend's TrainingCycle type expects."""

    id: int
    name: str
    day_count: int
    created_at: datetime
    updated_at: datetime
    is_default: bool = False

class UserCycleIds(BaseModel):
    cycle_ids: list[int]