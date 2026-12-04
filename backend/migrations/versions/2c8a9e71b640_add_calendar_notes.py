"""add calendar notes

Revision ID: 2c8a9e71b640
Revises: f1a7c2d8b340
Create Date: 2026-12-04 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "2c8a9e71b640"
down_revision: Union[str, Sequence[str], None] = "f1a7c2d8b340"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "calendar_notes",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("calendar_id", sa.String(length=36), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("color", sa.String(length=16), nullable=False),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("width", sa.Float(), nullable=False),
        sa.Column("height", sa.Float(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "color IN ('yellow', 'blue', 'green', 'pink', 'purple')",
            name="calendar_note_color",
        ),
        sa.CheckConstraint("x >= 0 AND x + width <= 1", name="calendar_note_x_bounds"),
        sa.CheckConstraint(
            "y >= 0 AND y + height / 1152.0 <= 1", name="calendar_note_y_bounds"
        ),
        sa.CheckConstraint("width > 0 AND width <= 1", name="calendar_note_width"),
        sa.CheckConstraint(
            "height >= 72 AND height <= 1152", name="calendar_note_height"
        ),
        sa.ForeignKeyConstraint(
            ["calendar_id"], ["calendars.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_calendar_notes_calendar_week",
        "calendar_notes",
        ["calendar_id", "week_start"],
    )


def downgrade() -> None:
    op.drop_index("ix_calendar_notes_calendar_week", table_name="calendar_notes")
    op.drop_table("calendar_notes")
