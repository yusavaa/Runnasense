from sqlalchemy import Column, Integer, Float, DateTime, ForeignKey, String
from sqlalchemy.orm import relationship
from app.db.database import Base

class Activity(Base):
    __tablename__ = "activities"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"), index=True)

    strava_activity_id = Column(String, unique=True, index=True)

    name = Column(String, nullable=True)
    type = Column(String, nullable=True)

    distance = Column(Float, nullable=False)
    moving_time = Column(Integer, nullable=False)
    elapsed_time = Column(Integer, nullable=True)

    start_date = Column(DateTime, nullable=False)

    average_speed = Column(Float, nullable=True)
    max_speed = Column(Float, nullable=True)

    average_heartrate = Column(Float, nullable=True)
    max_heartrate = Column(Float, nullable=True)

    average_cadence = Column(Float, nullable=True)

    total_elevation_gain = Column(Float, nullable=True)

    map_polyline = Column(String, nullable=True)

    user = relationship("User", back_populates="activities")
    splits = relationship("ActivitySplit", back_populates="activity", cascade="all, delete-orphan")
    stream = relationship("ActivityStream", back_populates="activity", uselist=False, cascade="all, delete-orphan")
