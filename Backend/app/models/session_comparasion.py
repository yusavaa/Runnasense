from sqlalchemy import Column, Integer, String, Float, Boolean, Enum, ForeignKey
from sqlalchemy.orm import relationship

from app.db.database import Base
from app.enums import PaceStatus, DistanceStatus, EffortStatus


class SessionComparison(Base):
    __tablename__ = "session_comparisons"

    id = Column(Integer, primary_key=True)

    weekly_evaluation_id = Column(Integer, ForeignKey("weekly_evaluations.id"), nullable=False)
    session_id = Column(Integer, ForeignKey("training_sessions.id"), nullable=False)
    activity_id = Column(Integer, ForeignKey("activities.id"), nullable=False)

    pace_status = Column(Enum(PaceStatus))
    distance_status = Column(Enum(DistanceStatus))
    effort_status = Column(Enum(EffortStatus))

    compliance_score = Column(Float)

    fatigue_flag = Column(Boolean)

    summary = Column(String)

    weekly_evaluation = relationship("WeeklyEvaluation", back_populates="session_comparisons")
    session = relationship("TrainingSession", back_populates="session_comparisons")
    activity = relationship("Activity")
