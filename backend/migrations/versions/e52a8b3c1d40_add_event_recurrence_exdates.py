"""add event recurrence exceptions

Revision ID: e52a8b3c1d40
Revises: d41f7c2a9b30
Create Date: 2026-11-11 12:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e52a8b3c1d40'
down_revision: Union[str, Sequence[str], None] = 'd41f7c2a9b30'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'events',
        sa.Column(
            'recurrence_exdates',
            sa.JSON(),
            server_default=sa.text("'[]'::json"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('events', 'recurrence_exdates')
