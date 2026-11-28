"""add user username

Revision ID: a9b4c6e2f1d8
Revises: e8c3b1a7f4d2
Create Date: 2026-11-18 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a9b4c6e2f1d8'
down_revision: Union[str, Sequence[str], None] = 'e8c3b1a7f4d2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('users', sa.Column('username', sa.String(length=30), nullable=True))
    op.create_index('ix_users_username', 'users', ['username'], unique=True)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_users_username', table_name='users')
    op.drop_column('users', 'username')
