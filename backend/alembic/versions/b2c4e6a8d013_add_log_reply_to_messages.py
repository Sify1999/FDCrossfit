"""add log_reply context to messages

Revision ID: b2c4e6a8d013
Revises: 9d8e7f6c5b4a
Create Date: 2026-12-23 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "b2c4e6a8d013"
down_revision: Union[str, None] = "9d8e7f6c5b4a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("log_reply", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("messages", "log_reply")
