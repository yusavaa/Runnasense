from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.enums import BlockType, TargetType

if TYPE_CHECKING:
    from app.models.training_session import TrainingSession


class TrainingSessionBlock(Base):
    __tablename__ = "training_session_blocks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("training_sessions.id"))
    order_index: Mapped[int] = mapped_column(Integer, default=1)
    block_type: Mapped[str] = mapped_column(String, default=BlockType.WORK.value)
    repeat_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_type: Mapped[str | None] = mapped_column(String, nullable=True)
    target_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    pace_min: Mapped[str | None] = mapped_column(String, nullable=True)
    pace_max: Mapped[str | None] = mapped_column(String, nullable=True)
    pace_min_sec_per_km: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pace_max_sec_per_km: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hr_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hr_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rpe_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rpe_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    session: Mapped["TrainingSession"] = relationship("TrainingSession", back_populates="blocks")
