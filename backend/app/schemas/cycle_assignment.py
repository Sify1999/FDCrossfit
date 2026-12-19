from datetime import date, datetime

from pydantic import BaseModel, Field


class AssignedCycleRead(BaseModel):
    """Same shape the frontend's TrainingCycle type expects."""

    id: int
    name: str
    day_count: int
    start_date: date | None = None
    created_at: datetime
    updated_at: datetime
    is_default: bool = False


class AssignedCycleInfo(BaseModel):
    cycle_id: int
    start_date: date | None = None


class UserCycleIds(BaseModel):
    cycle_ids: list[int]
    assignments: list[AssignedCycleInfo] = Field(default_factory=list)


class CycleAssignRequest(BaseModel):
    """Start date (Gregorian ISO date) of day 1 for this athlete."""

    start_date: date | None = None
