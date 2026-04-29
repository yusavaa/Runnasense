from sqlalchemy import Column, Integer, Float, ForeignKey
from sqlalchemy.orm import relationship
from app.db.database import Base

class ActivitySplit(Base):
    __tablename__ = "activity_splits"

    id = Column(Integer, primary_key=True, index=True)

    activity_id = Column(Integer, ForeignKey("activities.id"))

    split_index = Column(Integer)

    distance = Column(Float)
    moving_time = Column(Integer)
    elapsed_time = Column(Integer)

    average_speed = Column(Float)
    average_heartrate = Column(Float, nullable=True)
    elevation_difference = Column(Float)

    activity = relationship("Activity", back_populates="splits")
