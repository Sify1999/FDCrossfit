from __future__ import annotations

from datetime import date as date_type, datetime

from pydantic import BaseModel, Field


class WorkoutSection(BaseModel):
    id: str
    label: str = ""
    content: str = ""

    # ── Structured fields (all optional — backward compat) ────────────
    # Section type discriminator: "single", "complex", "conditioning",
    # "text", or None (treat as "text" for backward compat).
    type: str | None = None

    # Single-movement fields
    movement_id: int | None = None
    movement_name: str | None = None
    sets: int | None = None
    reps: str | None = None
    weight: str | None = None
    rest_seconds: int | None = None
    tempo: str | None = None

    # Complex fields
    complex_id: int | None = None
    complex_name: str | None = None
    # Each entry: {"movement_id": int, "movement_name": str, "reps": str}
    movements: list[dict] | None = None

    # Conditioning fields
    format: str | None = None  # "AMRAP", "EMOM", "FOR_TIME", "RFT", "TABATA", "CHIPPER"
    duration_minutes: float | None = None
    interval_minutes: float | None = None
    time_cap_minutes: float | None = None
    rounds: int | None = None
    work_seconds: int | None = None
    rest_seconds_interval: int | None = None

    # EMOM interval groups — each has a label and list of movements
    interval_groups: list[dict] | None = None

    # Generic notes (used by all types)
    notes: str | None = None

    # Score target type — what the athlete's result is based on
    # "rounds", "cal", "meters", "time", "reps", "sets", "weight"
    score_type: str | None = None

    # Ranking direction for the score target — "higher" or "lower"
    ranking_direction: str | None = None

    # Multi-set rows for single-movement sections
    movement_sets: list[dict] | None = None

    # Coach-prescribed intensity / effort fields
    rpe: str | None = None
    effort: str | None = None
    zone: str | None = None


class WorkoutBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    coach_name: str | None = Field(default=None, max_length=255)
    sections: list[WorkoutSection] = Field(default_factory=list)
    is_rest_day: bool = False


class WorkoutUpsert(WorkoutBase):
    """Body for PUT /api/workouts/{date} — creates the workout if it doesn't
    exist yet, otherwise fully replaces it. Simpler mental model than
    separate POST/PATCH for a "one workout per date" resource."""


class CycleWorkoutUpsert(WorkoutBase):
    """Body for PUT /api/cycles/{cycle_id}/days/{day_number}."""
    pass


class WorkoutRead(WorkoutBase):
    id: int
    date: date_type | None = None
    cycle_id: int | None = None
    day_number: int | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}