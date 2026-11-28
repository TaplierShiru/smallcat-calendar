"""add user time zone

Revision ID: b3f8c2d9a641
Revises: e52a8b3c1d40
Create Date: 2026-11-16 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b3f8c2d9a641'
down_revision: Union[str, Sequence[str], None] = 'e52a8b3c1d40'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'users',
        sa.Column(
            'time_zone',
            sa.String(length=64),
            server_default='UTC',
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('users', 'time_zone')
