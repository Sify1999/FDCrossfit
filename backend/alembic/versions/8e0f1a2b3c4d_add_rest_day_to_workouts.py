"""add is_rest_day to workouts

Revision ID: 8e0f1a2b3c4d
Revises: 7d9e0f1a2b3c
Create Date: 2026-12-20 18:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "8e0f1a2b3c4d"
down_revision: Union[str, None] = "7d9e0f1a2b3c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "workouts",
        sa.Column("is_rest_day", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("workouts", "is_rest_day")