from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import Boolean, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.enums import SessionPriority, SessionStatus, SessionType

if TYPE_CHECKING:
    from app.models.activity import Activity
    from app.models.session_comparasion import SessionComparison
    from app.models.training_session_block import TrainingSessionBlock
    from app.models.training_week import TrainingWeek


class TrainingSession(Base):
    __tablename__ = "training_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    week_id: Mapped[int] = mapped_column(ForeignKey("training_weeks.id"))
    linked_activity_id: Mapped[int | None] = mapped_column(ForeignKey("activities.id"), nullable=True)

    day: Mapped[str] = mapped_column(String)
    session_type: Mapped[str] = mapped_column(String, default=SessionType.EASY_RUN.value)
    priority: Mapped[str] = mapped_column(String, default=SessionPriority.MEDIUM.value)
    goal: Mapped[str | None] = mapped_column(Text, nullable=True)

    planned_distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    planned_duration_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    planned_load: Mapped[float | None] = mapped_column(Float, nullable=True)

    target_pace_min: Mapped[str | None] = mapped_column(String, nullable=True)
    target_pace_max: Mapped[str | None] = mapped_column(String, nullable=True)
    target_pace_min_sec_per_km: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_pace_max_sec_per_km: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_hr_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_hr_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_rpe_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_rpe_max: Mapped[int | None] = mapped_column(Integer, nullable=True)

    guidance: Mapped[str | None] = mapped_column(Text, nullable=True)
    success_hint: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[str] = mapped_column(String, default=SessionStatus.PLANNED.value)
    actual_completed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    actual_distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    actual_duration_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    actual_avg_pace: Mapped[str | None] = mapped_column(String, nullable=True)
    actual_avg_pace_sec_per_km: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actual_avg_hr: Mapped[float | None] = mapped_column(Float, nullable=True)
    actual_rpe: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actual_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    week: Mapped["TrainingWeek"] = relationship("TrainingWeek", back_populates="sessions")
    linked_activity: Mapped["Activity | None"] = relationship("Activity")
    blocks: Mapped[list["TrainingSessionBlock"]] = relationship(
        "TrainingSessionBlock",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="TrainingSessionBlock.order_index",
    )
    session_comparisons: Mapped[list["SessionComparison"]] = relationship(
        "SessionComparison",
        back_populates="session",
    )
