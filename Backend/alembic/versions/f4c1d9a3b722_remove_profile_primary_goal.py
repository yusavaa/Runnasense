"""remove_profile_primary_goal

Revision ID: f4c1d9a3b722
Revises: d62a2f4eb5c1
Create Date: 2026-04-26 22:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "f4c1d9a3b722"
down_revision: Union[str, Sequence[str], None] = "d62a2f4eb5c1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_column("profiles", "primary_goal")


def downgrade() -> None:
    """Downgrade schema."""
    op.add_column("profiles", sa.Column("primary_goal", sa.String(), nullable=True))
