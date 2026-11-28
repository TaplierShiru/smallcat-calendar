"""add user avatar

Revision ID: e8c3b1a7f4d2
Revises: d5e7a1c9f3b2
Create Date: 2026-11-16 15:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e8c3b1a7f4d2'
down_revision: Union[str, Sequence[str], None] = 'd5e7a1c9f3b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('users', sa.Column('avatar_key', sa.String(length=512), nullable=True))
    op.add_column(
        'users',
        sa.Column('avatar_content_type', sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('users', 'avatar_content_type')
    op.drop_column('users', 'avatar_key')
