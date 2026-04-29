# modules/activity/stream_model.py

from sqlalchemy import Column, Integer, ForeignKey, JSON
from sqlalchemy.orm import relationship
from app.db.database import Base

"""
Stream Keys:
    time, latlng, altitude, distance, velocity_smooth, heartrate, cadence, watts, temp, moving, grade_smooth
"""

class ActivityStream(Base):
    __tablename__ = "activity_streams"

    id = Column(Integer, primary_key=True, index=True)

    activity_id = Column(Integer, ForeignKey("activities.id"), unique=True)

    stream_data = Column(JSON)

    activity = relationship("Activity", back_populates="stream")
