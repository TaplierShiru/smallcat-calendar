"""add user calendar preferences

Revision ID: f1a7c2d8b340
Revises: a9b4c6e2f1d8
Create Date: 2026-11-24 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f1a7c2d8b340'
down_revision: Union[str, Sequence[str], None] = 'a9b4c6e2f1d8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('users', sa.Column('calendar_view', sa.String(length=16), nullable=True))
    op.add_column(
        'users',
        sa.Column(
            'visible_calendar_ids',
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('users', 'visible_calendar_ids')
    op.drop_column('users', 'calendar_view')
