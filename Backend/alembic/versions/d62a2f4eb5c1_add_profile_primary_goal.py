"""add_profile_primary_goal

Revision ID: d62a2f4eb5c1
Revises: c4f7e21d9b8a
Create Date: 2026-04-26 22:05:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "d62a2f4eb5c1"
down_revision: Union[str, Sequence[str], None] = "c4f7e21d9b8a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("profiles", sa.Column("primary_goal", sa.String(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("profiles", "primary_goal")
