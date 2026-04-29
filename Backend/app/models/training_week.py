from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.enums import TrainingPhase

if TYPE_CHECKING:
    from app.models.evaluation import WeeklyEvaluation
    from app.models.training_plan import TrainingPlan
    from app.models.training_session import TrainingSession


class TrainingWeek(Base):
    __tablename__ = "training_weeks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("training_plans.id"))
    week_number: Mapped[int] = mapped_column(Integer)
    phase: Mapped[str] = mapped_column(String, default=TrainingPhase.BASE.value)
    target_distance_km: Mapped[float] = mapped_column(Float, default=0.0)
    actual_distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    focus: Mapped[str | None] = mapped_column(String, nullable=True)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
    adaptation_action: Mapped[str | None] = mapped_column(String, nullable=True)
    adaptation_reason: Mapped[str | None] = mapped_column(String, nullable=True)

    plan: Mapped["TrainingPlan"] = relationship("TrainingPlan", back_populates="weeks")
    sessions: Mapped[list["TrainingSession"]] = relationship(
        "TrainingSession",
        back_populates="week",
        cascade="all, delete-orphan",
        order_by="TrainingSession.day",
    )
    evaluation: Mapped["WeeklyEvaluation | None"] = relationship(
        "WeeklyEvaluation",
        back_populates="week",
        uselist=False,
        cascade="all, delete-orphan",
    )
