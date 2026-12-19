from datetime import date, datetime

from pydantic import BaseModel, Field


class TrainingCycleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)


class TrainingCycleUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=255)
    day_count: int | None = Field(default=None, ge=1)


class TrainingCycleRead(BaseModel):
    id: int
    name: str
    day_count: int
    start_date: date | None = None
    created_at: datetime
    updated_at: datetime
    is_default: bool = False

    model_config = {"from_attributes": True}


class SetTodayRequest(BaseModel):
    """The date the coach considers "today" (client's local date, Gregorian ISO).
    When omitted the server uses today's date in Iran."""

    today: date | None = None


class AppendCycleResult(BaseModel):
    cycle: TrainingCycleRead          # the target cycle, with its new day_count
    copied_workouts: int              # how many programmed days were copied
    first_new_day: int
    last_new_day: int
