"""add start_date to training cycles and cycle assignments

Revision ID: 7d9e0f1a2b3c
Revises: 6c8d0e2f4a31
Create Date: 2026-12-20 12:00:00.000000

Cycles now show real calendar dates (Iranian/Jalali on the UI) instead of
day/week numbers. `training_cycles.start_date` is the shared start date of
the default cycle (and the fallback for coaches); `cycle_assignments.start_date`
is the per-athlete start date, so two athletes assigned the same cycle can
start on different days.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "7d9e0f1a2b3c"
down_revision: Union[str, None] = "6c8d0e2f4a31"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("training_cycles", sa.Column("start_date", sa.Date(), nullable=True))
    # Existing cycles: day 1 falls on the day the cycle was created (Iran time).
    op.execute(
        "UPDATE training_cycles "
        "SET start_date = (created_at AT TIME ZONE 'Asia/Tehran')::date "
        "WHERE start_date IS NULL"
    )
    op.alter_column("training_cycles", "start_date", nullable=False)

    op.add_column("cycle_assignments", sa.Column("start_date", sa.Date(), nullable=True))
    # Existing assignments inherit their cycle's start date until changed.
    op.execute(
        "UPDATE cycle_assignments a "
        "SET start_date = c.start_date "
        "FROM training_cycles c "
        "WHERE a.cycle_id = c.id AND a.start_date IS NULL"
    )


def downgrade() -> None:
    op.drop_column("cycle_assignments", "start_date")
    op.drop_column("training_cycles", "start_date")
