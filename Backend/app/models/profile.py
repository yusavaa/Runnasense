from sqlalchemy import Column, Integer, String, Float, ForeignKey, JSON
from sqlalchemy.orm import relationship
from app.db.database import Base

class UserProfile(Base):
    __tablename__ = "profiles"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"), unique=True)

    age = Column(Integer, nullable=True)
    weight = Column(Float, nullable=True)
    height = Column(Float, nullable=True)

    max_heart_rate = Column(Integer, nullable=True)
    resting_heart_rate = Column(Integer, nullable=True)

    fitness_level = Column(String, nullable=True)
    # contoh: beginner, intermediate, advanced
    running_days_per_week = Column(Integer, nullable=True)
    preferred_training_days = Column(JSON, nullable=True)

    best_5k_time = Column(Integer, nullable=True)

    weekly_target_distance = Column(Float, nullable=True)

    user = relationship("User", back_populates="profile")
