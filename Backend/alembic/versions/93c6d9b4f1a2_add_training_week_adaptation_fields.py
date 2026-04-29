"""add_training_week_adaptation_fields

Revision ID: 93c6d9b4f1a2
Revises: 777800ad3199
Create Date: 2026-04-24 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "93c6d9b4f1a2"
down_revision: Union[str, Sequence[str], None] = "777800ad3199"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("training_weeks", sa.Column("focus", sa.String(), nullable=True))
    op.add_column("training_weeks", sa.Column("notes", sa.String(), nullable=True))
    op.add_column("training_weeks", sa.Column("sessions_generated", sa.Boolean(), nullable=True))
    op.add_column("training_weeks", sa.Column("adaptation_action", sa.String(), nullable=True))
    op.add_column("training_weeks", sa.Column("adaptation_reason", sa.String(), nullable=True))
    op.execute("UPDATE training_weeks SET sessions_generated = false WHERE sessions_generated IS NULL")
    op.alter_column("training_weeks", "sessions_generated", nullable=False)


def downgrade() -> None:
    op.drop_column("training_weeks", "adaptation_reason")
    op.drop_column("training_weeks", "adaptation_action")
    op.drop_column("training_weeks", "sessions_generated")
    op.drop_column("training_weeks", "notes")
    op.drop_column("training_weeks", "focus")
