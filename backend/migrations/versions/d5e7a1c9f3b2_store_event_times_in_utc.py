"""store event times in UTC

Revision ID: d5e7a1c9f3b2
Revises: c4a9e1f7b2d3
Create Date: 2026-11-16 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd5e7a1c9f3b2'
down_revision: Union[str, Sequence[str], None] = 'c4a9e1f7b2d3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Convert existing UTC+4 event times to UTC and drop the event zone."""
    op.execute(
        """
        UPDATE events
        SET
            date = ((date + start) - interval '4 hours')::date,
            start = ((date + start) - interval '4 hours')::time,
            end_date = ((end_date + "end") - interval '4 hours')::date,
            "end" = ((end_date + "end") - interval '4 hours')::time
        WHERE all_day = false AND start IS NOT NULL AND "end" IS NOT NULL
        """
    )
    op.drop_column('events', 'time_zone')


def downgrade() -> None:
    """Restore the event zone and UTC+4 civil times."""
    op.add_column(
        'events',
        sa.Column('time_zone', sa.String(length=64), nullable=True),
    )
    op.execute("UPDATE events SET time_zone = 'Etc/GMT-4' WHERE time_zone IS NULL")
    op.alter_column(
        'events',
        'time_zone',
        existing_type=sa.String(length=64),
        nullable=False,
        server_default='UTC',
    )
    op.execute(
        """
        UPDATE events
        SET
            date = ((date + start) + interval '4 hours')::date,
            start = ((date + start) + interval '4 hours')::time,
            end_date = ((end_date + "end") + interval '4 hours')::date,
            "end" = ((end_date + "end") + interval '4 hours')::time
        WHERE all_day = false AND start IS NOT NULL AND "end" IS NOT NULL
        """
    )
