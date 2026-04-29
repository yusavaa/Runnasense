from sqlalchemy import Column, Integer, Float, ForeignKey, Enum, String
from sqlalchemy.orm import relationship

from app.db.database import Base
from app.enums import ProgressTrend, RiskLevel


class WeeklyEvaluation(Base):
    __tablename__ = "weekly_evaluations"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"))
    week_id = Column(Integer, ForeignKey("training_weeks.id"))

    completion_rate = Column(Float)
    total_distance_km = Column(Float)

    avg_pace = Column(Float)
    avg_compliance_score = Column(Float)

    fatigue_score = Column(Float)

    trend = Column(Enum(ProgressTrend))
    risk_level = Column(Enum(RiskLevel))

    summary = Column(String)

    user = relationship("User", back_populates="weekly_evaluations")
    week = relationship("TrainingWeek", back_populates="evaluation")
    session_comparisons = relationship(
        "SessionComparison",
        back_populates="weekly_evaluation",
        cascade="all, delete-orphan",
    )
