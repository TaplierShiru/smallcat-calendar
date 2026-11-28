"""add event recurrence

Revision ID: d41f7c2a9b30
Revises: db9dc80a11af
Create Date: 2026-11-11 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd41f7c2a9b30'
down_revision: Union[str, Sequence[str], None] = 'db9dc80a11af'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'events',
        sa.Column('recurrence', sa.String(length=16), server_default='none', nullable=False),
    )
    op.add_column('events', sa.Column('recurrence_until', sa.Date(), nullable=True))
    op.create_check_constraint(
        'event_recurrence',
        'events',
        "recurrence IN ('none', 'daily', 'weekly', 'monthly', 'yearly')",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('event_recurrence', 'events', type_='check')
    op.drop_column('events', 'recurrence_until')
    op.drop_column('events', 'recurrence')
