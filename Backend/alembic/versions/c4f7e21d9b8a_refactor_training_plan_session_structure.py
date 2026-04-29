"""refactor_training_plan_session_structure

Revision ID: c4f7e21d9b8a
Revises: a6e9b7f3c214
Create Date: 2026-04-24 00:00:02.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c4f7e21d9b8a"
down_revision: Union[str, Sequence[str], None] = "a6e9b7f3c214"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("training_weeks", "target_distance", new_column_name="target_distance_km")
    op.alter_column("training_weeks", "actual_distance", new_column_name="actual_distance_km")
    op.drop_column("training_weeks", "sessions_generated")

    op.alter_column("training_sessions", "type", new_column_name="session_type")
    op.alter_column("training_sessions", "distance_km", new_column_name="planned_distance_km")
    op.alter_column("training_sessions", "pace_min", new_column_name="target_pace_min")
    op.alter_column("training_sessions", "pace_max", new_column_name="target_pace_max")
    op.alter_column("training_sessions", "pace_min_sec_per_km", new_column_name="target_pace_min_sec_per_km")
    op.alter_column("training_sessions", "pace_max_sec_per_km", new_column_name="target_pace_max_sec_per_km")
    op.alter_column("training_sessions", "hr_min", new_column_name="target_hr_min")
    op.alter_column("training_sessions", "hr_max", new_column_name="target_hr_max")
    op.alter_column("training_sessions", "rpe_min", new_column_name="target_rpe_min")
    op.alter_column("training_sessions", "rpe_max", new_column_name="target_rpe_max")
    op.alter_column("training_sessions", "success_criteria_primary", new_column_name="success_hint")
    op.alter_column("training_sessions", "actual_distance", new_column_name="actual_distance_km")

    op.add_column("training_sessions", sa.Column("planned_duration_min", sa.Float(), nullable=True))
    op.add_column("training_sessions", sa.Column("planned_load", sa.Float(), nullable=True))
    op.add_column("training_sessions", sa.Column("actual_completed", sa.Boolean(), nullable=True))
    op.add_column("training_sessions", sa.Column("actual_duration_min", sa.Float(), nullable=True))
    op.add_column("training_sessions", sa.Column("actual_avg_hr", sa.Float(), nullable=True))
    op.add_column("training_sessions", sa.Column("actual_rpe", sa.Integer(), nullable=True))
    op.add_column("training_sessions", sa.Column("actual_notes", sa.Text(), nullable=True))

    op.execute("UPDATE training_sessions SET priority = 'medium' WHERE priority IS NULL")
    op.execute("UPDATE training_sessions SET goal = purpose WHERE goal IS NULL AND purpose IS NOT NULL")
    op.execute(
        """
        UPDATE training_sessions
        SET actual_completed = CASE
            WHEN status IN ('completed', 'partial') THEN true
            WHEN status = 'skipped' THEN false
            ELSE NULL
        END
        WHERE actual_completed IS NULL
        """
    )
    op.execute(
        """
        UPDATE training_sessions
        SET planned_load = planned_distance_km * target_rpe_max
        WHERE planned_load IS NULL
          AND planned_distance_km IS NOT NULL
          AND target_rpe_max IS NOT NULL
        """
    )

    op.drop_column("training_sessions", "talk_test")
    op.drop_column("training_sessions", "purpose")
    op.drop_column("training_sessions", "success_criteria_secondary")

    op.create_table(
        "training_session_blocks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("session_id", sa.Integer(), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.Column("block_type", sa.String(), nullable=False),
        sa.Column("repeat_count", sa.Integer(), nullable=True),
        sa.Column("target_type", sa.String(), nullable=True),
        sa.Column("target_value", sa.Float(), nullable=True),
        sa.Column("pace_min", sa.String(), nullable=True),
        sa.Column("pace_max", sa.String(), nullable=True),
        sa.Column("pace_min_sec_per_km", sa.Integer(), nullable=True),
        sa.Column("pace_max_sec_per_km", sa.Integer(), nullable=True),
        sa.Column("hr_min", sa.Integer(), nullable=True),
        sa.Column("hr_max", sa.Integer(), nullable=True),
        sa.Column("rpe_min", sa.Integer(), nullable=True),
        sa.Column("rpe_max", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["session_id"], ["training_sessions.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_training_session_blocks_id"), "training_session_blocks", ["id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_training_session_blocks_id"), table_name="training_session_blocks")
    op.drop_table("training_session_blocks")

    op.add_column("training_sessions", sa.Column("success_criteria_secondary", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("purpose", sa.String(), nullable=True))
    op.add_column("training_sessions", sa.Column("talk_test", sa.String(), nullable=True))

    op.drop_column("training_sessions", "actual_notes")
    op.drop_column("training_sessions", "actual_rpe")
    op.drop_column("training_sessions", "actual_avg_hr")
    op.drop_column("training_sessions", "actual_duration_min")
    op.drop_column("training_sessions", "actual_completed")
    op.drop_column("training_sessions", "planned_load")
    op.drop_column("training_sessions", "planned_duration_min")

    op.alter_column("training_sessions", "actual_distance_km", new_column_name="actual_distance")
    op.alter_column("training_sessions", "success_hint", new_column_name="success_criteria_primary")
    op.alter_column("training_sessions", "target_rpe_max", new_column_name="rpe_max")
    op.alter_column("training_sessions", "target_rpe_min", new_column_name="rpe_min")
    op.alter_column("training_sessions", "target_hr_max", new_column_name="hr_max")
    op.alter_column("training_sessions", "target_hr_min", new_column_name="hr_min")
    op.alter_column("training_sessions", "target_pace_max_sec_per_km", new_column_name="pace_max_sec_per_km")
    op.alter_column("training_sessions", "target_pace_min_sec_per_km", new_column_name="pace_min_sec_per_km")
    op.alter_column("training_sessions", "target_pace_max", new_column_name="pace_max")
    op.alter_column("training_sessions", "target_pace_min", new_column_name="pace_min")
    op.alter_column("training_sessions", "planned_distance_km", new_column_name="distance_km")
    op.alter_column("training_sessions", "session_type", new_column_name="type")

    op.add_column("training_weeks", sa.Column("sessions_generated", sa.Boolean(), nullable=True))
    op.execute("UPDATE training_weeks SET sessions_generated = false WHERE sessions_generated IS NULL")
    op.alter_column("training_weeks", "sessions_generated", nullable=False)
    op.alter_column("training_weeks", "actual_distance_km", new_column_name="actual_distance")
    op.alter_column("training_weeks", "target_distance_km", new_column_name="target_distance")
