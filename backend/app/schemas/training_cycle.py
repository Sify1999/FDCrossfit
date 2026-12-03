from datetime import datetime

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
    created_at: datetime
    updated_at: datetime
    is_default: bool = False

    model_config = {"from_attributes": True}


class AppendCycleResult(BaseModel):
    cycle: TrainingCycleRead          # the target cycle, with its new day_count
    copied_workouts: int              # how many programmed days were copied
    first_new_day: int
    last_new_day: int

