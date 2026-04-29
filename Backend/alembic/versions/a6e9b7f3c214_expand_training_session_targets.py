"""expand_training_session_targets

Revision ID: a6e9b7f3c214
Revises: 93c6d9b4f1a2
Create Date: 2026-04-24 00:00:01.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a6e9b7f3c214"
down_revision: Union[str, Sequence[str], None] = "93c6d9b4f1a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("training_sessions", sa.Column("priority", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("goal", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("pace_min_sec_per_km", sa.Integer(), nullable=True))
    op.add_column("training_sessions", sa.Column("pace_max_sec_per_km", sa.Integer(), nullable=True))
    op.add_column("training_sessions", sa.Column("hr_min", sa.Integer(), nullable=True))
    op.add_column("training_sessions", sa.Column("hr_max", sa.Integer(), nullable=True))
    op.add_column("training_sessions", sa.Column("guidance", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("success_criteria_primary", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("success_criteria_secondary", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("actual_avg_pace_sec_per_km", sa.Integer(), nullable=True))

    op.execute("UPDATE training_sessions SET priority = 'medium' WHERE priority IS NULL")
    op.execute("UPDATE training_sessions SET goal = purpose WHERE goal IS NULL AND purpose IS NOT NULL")
    op.execute(
        """
        UPDATE training_sessions
        SET pace_min_sec_per_km = (
            CASE
                WHEN pace_min ~ '^[0-9]{1,2}:[0-9]{2}'
                THEN (split_part(pace_min, ':', 1)::int * 60) +
                     substring(split_part(pace_min, ':', 2) from '^[0-9]{2}')::int
                ELSE NULL
            END
        )
        WHERE pace_min IS NOT NULL AND pace_min_sec_per_km IS NULL
        """
    )
    op.execute(
        """
        UPDATE training_sessions
        SET pace_max_sec_per_km = (
            CASE
                WHEN pace_max ~ '^[0-9]{1,2}:[0-9]{2}'
                THEN (split_part(pace_max, ':', 1)::int * 60) +
                     substring(split_part(pace_max, ':', 2) from '^[0-9]{2}')::int
                ELSE NULL
            END
        )
        WHERE pace_max IS NOT NULL AND pace_max_sec_per_km IS NULL
        """
    )
    op.execute(
        """
        UPDATE training_sessions
        SET actual_avg_pace_sec_per_km = (
            CASE
                WHEN actual_avg_pace ~ '^[0-9]{1,2}:[0-9]{2}'
                THEN (split_part(actual_avg_pace, ':', 1)::int * 60) +
                     substring(split_part(actual_avg_pace, ':', 2) from '^[0-9]{2}')::int
                ELSE NULL
            END
        )
        WHERE actual_avg_pace IS NOT NULL AND actual_avg_pace_sec_per_km IS NULL
        """
    )


def downgrade() -> None:
    op.drop_column("training_sessions", "actual_avg_pace_sec_per_km")
    op.drop_column("training_sessions", "success_criteria_secondary")
    op.drop_column("training_sessions", "success_criteria_primary")
    op.drop_column("training_sessions", "guidance")
    op.drop_column("training_sessions", "hr_max")
    op.drop_column("training_sessions", "hr_min")
    op.drop_column("training_sessions", "pace_max_sec_per_km")
    op.drop_column("training_sessions", "pace_min_sec_per_km")
    op.drop_column("training_sessions", "goal")
    op.drop_column("training_sessions", "priority")
