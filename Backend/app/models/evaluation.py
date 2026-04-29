from sqlalchemy import Boolean, Column, DateTime, Enum, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.database import Base
from app.enums import ProgressTrend, RiskLevel


class WeeklyEvaluation(Base):
    __tablename__ = "weekly_evaluations"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"))
    week_id = Column(Integer, ForeignKey("training_weeks.id"))

    completion_rate = Column(Float)
    total_distance_km = Column(Float)
    planned_distance_km = Column(Float)
    actual_distance_km = Column(Float)

    avg_pace = Column(Float)
    avg_compliance_score = Column(Float)

    fatigue_score = Column(Float)
    planned_session_count = Column(Integer)
    completed_session_count = Column(Integer)
    partial_session_count = Column(Integer)
    skipped_session_count = Column(Integer)
    skipped_key_session_count = Column(Integer)
    planned_load = Column(Float)
    actual_load = Column(Float)
    distance_completion_ratio = Column(Float)
    load_completion_ratio = Column(Float)

    trend = Column(Enum(ProgressTrend))
    risk_level = Column(Enum(RiskLevel))

    summary = Column(Text)
    adaptation_recommendation = Column(String)
    key_findings = Column(JSON)
    next_week_focus = Column(Text)
    coach_note = Column(Text)
    metrics_snapshot = Column(JSON)
    llm_output = Column(JSON)
    model = Column(String)
    generated_at = Column(DateTime(timezone=True), server_default=func.now())
    is_stale = Column(Boolean, nullable=False, default=False)

    user = relationship("User", back_populates="weekly_evaluations")
    week = relationship("TrainingWeek", back_populates="evaluation")
    session_comparisons = relationship(
        "SessionComparison",
        back_populates="weekly_evaluation",
        cascade="all, delete-orphan",
    )
