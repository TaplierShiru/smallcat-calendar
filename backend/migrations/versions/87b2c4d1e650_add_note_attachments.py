"""add note attachments

Revision ID: 87b2c4d1e650
Revises: 2c8a9e71b640
Create Date: 2026-12-04 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "87b2c4d1e650"
down_revision: Union[str, Sequence[str], None] = "2c8a9e71b640"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        "attachments",
        "event_id",
        existing_type=sa.String(length=36),
        nullable=True,
    )
    op.add_column(
        "attachments", sa.Column("note_id", sa.String(length=36), nullable=True)
    )
    op.create_foreign_key(
        "fk_attachments_note_id_calendar_notes",
        "attachments",
        "calendar_notes",
        ["note_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_attachments_note_id", "attachments", ["note_id"])
    op.create_check_constraint(
        "attachment_one_parent",
        "attachments",
        "(event_id IS NOT NULL AND note_id IS NULL) OR "
        "(event_id IS NULL AND note_id IS NOT NULL)",
    )


def downgrade() -> None:
    op.alter_column(
        "attachments",
        "event_id",
        existing_type=sa.String(length=36),
        nullable=False,
    )
    op.drop_constraint("attachment_one_parent", "attachments", type_="check")
    op.drop_index("ix_attachments_note_id", table_name="attachments")
    op.drop_constraint(
        "fk_attachments_note_id_calendar_notes", "attachments", type_="foreignkey"
    )
    op.drop_column("attachments", "note_id")
