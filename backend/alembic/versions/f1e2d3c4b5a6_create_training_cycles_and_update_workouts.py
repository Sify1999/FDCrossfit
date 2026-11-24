"""create training_cycles and update workouts for cycle support

Revision ID: f1e2d3c4b5a6
Revises: f7a6b5c4d3e2
Create Date: 2026-11-17 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "f1e2d3c4b5a6"
down_revision: Union[str, None] = "f7a6b5c4d3e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── Create training_cycles table ──────────────────────────────────
    op.create_table(
        "training_cycles",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("day_count", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("created_by_id", sa.Integer(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["created_by_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    # ── Add cycle columns to workouts ─────────────────────────────────
    # Make date nullable (existing rows keep their date)
    op.alter_column("workouts", "date", nullable=True)
    # Drop the old unique INDEX on date (the original migration 8f2b6c1a9d3e
    # used create_index with unique=True, which creates a unique INDEX, not a
    # named UNIQUE CONSTRAINT. So we drop the index, not a constraint.)
    op.drop_index(op.f("ix_workouts_date"), table_name="workouts")
    # Add cycle_id and day_number columns
    op.add_column(
        "workouts",
        sa.Column("cycle_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "workouts",
        sa.Column("day_number", sa.Integer(), nullable=True),
    )
    op.create_index(
        op.f("ix_workouts_cycle_id"), "workouts", ["cycle_id"], unique=False
    )
    op.create_foreign_key(
        "fk_workouts_cycle_id",
        "workouts",
        "training_cycles",
        ["cycle_id"],
        ["id"],
        ondelete="CASCADE",
    )
    # Unique constraint: one workout per day per cycle
    op.create_unique_constraint(
        "uq_workout_cycle_day", "workouts", ["cycle_id", "day_number"]
    )


def downgrade() -> None:
    # Remove cycle constraints/columns from workouts
    op.drop_constraint("uq_workout_cycle_day", "workouts", type_="unique")
    op.drop_constraint("fk_workouts_cycle_id", "workouts", type_="foreignkey")
    op.drop_index(op.f("ix_workouts_cycle_id"), table_name="workouts")
    op.drop_column("workouts", "day_number")
    op.drop_column("workouts", "cycle_id")
    # Restore unique index on date
    op.create_index(op.f("ix_workouts_date"), "workouts", ["date"], unique=True)
    op.alter_column("workouts", "date", nullable=False)
    # Drop training_cycles table
    op.drop_table("training_cycles")