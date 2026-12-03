"""add is_default to training_cycles

Revision ID: 5b7c9d1e3f20
Revises: 40447199c38d
Create Date: 2026-11-28 12:00:00.000000

One cycle at most can be the default ("general") cycle every athlete sees.
A partial unique index enforces that in the database, so two coaches
clicking at the same moment can never create two defaults.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "5b7c9d1e3f20"
down_revision: Union[str, None] = "40447199c38d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "training_cycles",
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(
        "uq_training_cycles_single_default",
        "training_cycles",
        ["is_default"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )


def downgrade() -> None:
    op.drop_index("uq_training_cycles_single_default", table_name="training_cycles")
    op.drop_column("training_cycles", "is_default")