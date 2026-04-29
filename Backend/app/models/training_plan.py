from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING

from sqlalchemy import Date, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.enums import TrainingPlanStatus

if TYPE_CHECKING:
    from app.models.training_week import TrainingWeek
    from app.models.user import User


class TrainingPlan(Base):
    __tablename__ = "training_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    goal: Mapped[str] = mapped_column(String)
    goal_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    duration_weeks: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String, default=TrainingPlanStatus.ACTIVE.value)

    user: Mapped["User"] = relationship("User", back_populates="training_plans")
    weeks: Mapped[list["TrainingWeek"]] = relationship(
        "TrainingWeek",
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="TrainingWeek.week_number",
    )
