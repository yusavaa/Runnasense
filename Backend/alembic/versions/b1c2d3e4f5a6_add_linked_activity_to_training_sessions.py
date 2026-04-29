"""add linked activity to training sessions

Revision ID: b1c2d3e4f5a6
Revises: f4c1d9a3b722
Create Date: 2026-04-27 14:35:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "b1c2d3e4f5a6"
down_revision: Union[str, Sequence[str], None] = "f4c1d9a3b722"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "training_sessions",
        sa.Column("linked_activity_id", sa.Integer(), nullable=True),
    )
    op.create_foreign_key(
        "fk_training_sessions_linked_activity_id_activities",
        "training_sessions",
        "activities",
        ["linked_activity_id"],
        ["id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_training_sessions_linked_activity_id_activities",
        "training_sessions",
        type_="foreignkey",
    )
    op.drop_column("training_sessions", "linked_activity_id")
