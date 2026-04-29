"""add weekly review fields

Revision ID: e8a1f2c3d4b5
Revises: b1c2d3e4f5a6
Create Date: 2026-04-29 00:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e8a1f2c3d4b5"
down_revision: Union[str, Sequence[str], None] = "b1c2d3e4f5a6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("weekly_evaluations", sa.Column("planned_distance_km", sa.Float(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("actual_distance_km", sa.Float(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("planned_session_count", sa.Integer(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("completed_session_count", sa.Integer(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("partial_session_count", sa.Integer(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("skipped_session_count", sa.Integer(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("skipped_key_session_count", sa.Integer(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("planned_load", sa.Float(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("actual_load", sa.Float(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("distance_completion_ratio", sa.Float(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("load_completion_ratio", sa.Float(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("adaptation_recommendation", sa.String(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("key_findings", sa.JSON(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("next_week_focus", sa.Text(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("coach_note", sa.Text(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("metrics_snapshot", sa.JSON(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("llm_output", sa.JSON(), nullable=True))
    op.add_column("weekly_evaluations", sa.Column("model", sa.String(), nullable=True))
    op.add_column(
        "weekly_evaluations",
        sa.Column("generated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
    )
    op.add_column(
        "weekly_evaluations",
        sa.Column("is_stale", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    op.alter_column(
        "weekly_evaluations",
        "summary",
        existing_type=sa.String(),
        type_=sa.Text(),
        existing_nullable=True,
    )
    op.create_unique_constraint("uq_weekly_evaluations_week_id", "weekly_evaluations", ["week_id"])


def downgrade() -> None:
    op.drop_constraint("uq_weekly_evaluations_week_id", "weekly_evaluations", type_="unique")
    op.alter_column(
        "weekly_evaluations",
        "summary",
        existing_type=sa.Text(),
        type_=sa.String(),
        existing_nullable=True,
    )
    op.drop_column("weekly_evaluations", "is_stale")
    op.drop_column("weekly_evaluations", "generated_at")
    op.drop_column("weekly_evaluations", "model")
    op.drop_column("weekly_evaluations", "llm_output")
    op.drop_column("weekly_evaluations", "metrics_snapshot")
    op.drop_column("weekly_evaluations", "coach_note")
    op.drop_column("weekly_evaluations", "next_week_focus")
    op.drop_column("weekly_evaluations", "key_findings")
    op.drop_column("weekly_evaluations", "adaptation_recommendation")
    op.drop_column("weekly_evaluations", "load_completion_ratio")
    op.drop_column("weekly_evaluations", "distance_completion_ratio")
    op.drop_column("weekly_evaluations", "actual_load")
    op.drop_column("weekly_evaluations", "planned_load")
    op.drop_column("weekly_evaluations", "skipped_key_session_count")
    op.drop_column("weekly_evaluations", "skipped_session_count")
    op.drop_column("weekly_evaluations", "partial_session_count")
    op.drop_column("weekly_evaluations", "completed_session_count")
    op.drop_column("weekly_evaluations", "planned_session_count")
    op.drop_column("weekly_evaluations", "actual_distance_km")
    op.drop_column("weekly_evaluations", "planned_distance_km")
