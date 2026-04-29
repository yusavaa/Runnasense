from sqlalchemy import Column, Integer, String, BigInteger, DateTime
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    strava_athlete_id = Column(BigInteger, unique=True, nullable=False)

    username = Column(String, nullable=True)
    first_name = Column(String, nullable=True)
    last_name = Column(String, nullable=True)
    sex = Column(String, nullable=True)
    access_token = Column(String, nullable=True)
    refresh_token = Column(String, nullable=True)
    token_expires_at = Column(Integer, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    profile = relationship("UserProfile", back_populates="user", uselist=False)
    activities = relationship("Activity", back_populates="user")
    training_plans = relationship("TrainingPlan", back_populates="user")
    weekly_evaluations = relationship("WeeklyEvaluation", back_populates="user")

    @property
    def has_strava_connection(self) -> bool:
        return bool(self.access_token and self.refresh_token)
