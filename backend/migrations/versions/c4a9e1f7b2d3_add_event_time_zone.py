"""add event time zone

Revision ID: c4a9e1f7b2d3
Revises: b3f8c2d9a641
Create Date: 2026-11-16 13:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c4a9e1f7b2d3'
down_revision: Union[str, Sequence[str], None] = 'b3f8c2d9a641'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'events',
        sa.Column('time_zone', sa.String(length=64), nullable=True),
    )
    # Existing events had no stored zone; keep their clock times as UTC+4.
    op.execute("UPDATE events SET time_zone = 'Etc/GMT-4' WHERE time_zone IS NULL")
    op.alter_column(
        'events',
        'time_zone',
        existing_type=sa.String(length=64),
        nullable=False,
        server_default='UTC',
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('events', 'time_zone')
