from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.enums import (
    BlockType,
    ProgressTrend,
    RiskLevel,
    SessionPriority,
    SessionStatus,
    SessionType,
    TargetType,
    TrainingPhase,
    TrainingPlanStatus,
)
from app.schemas.activity import ActivityResponse


class TrainingSessionBlockBase(BaseModel):
    order_index: int = Field(default=1, ge=1)
    block_type: BlockType = Field(default=BlockType.WORK)
    repeat_count: int | None = Field(default=None, ge=1)
    target_type: TargetType | None = None
    target_value: float | None = Field(default=None, ge=0)
    pace_min: str | None = None
    pace_max: str | None = None
    hr_min: int | None = Field(default=None, ge=1, le=260)
    hr_max: int | None = Field(default=None, ge=1, le=260)
    rpe_min: int | None = Field(default=None, ge=1, le=10)
    rpe_max: int | None = Field(default=None, ge=1, le=10)
    notes: str | None = None


class TrainingSessionBlockCreate(TrainingSessionBlockBase):
    pass


class TrainingSessionBlockRead(TrainingSessionBlockBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pace_min_sec_per_km: int | None = None
    pace_max_sec_per_km: int | None = None


class TrainingSessionBase(BaseModel):
    day: str
    session_type: SessionType
    priority: SessionPriority = SessionPriority.MEDIUM
    goal: str | None = None
    planned_distance_km: float | None = Field(default=None, ge=0)
    planned_duration_min: float | None = Field(default=None, ge=0)
    planned_load: float | None = Field(default=None, ge=0)
    target_pace_min: str | None = None
    target_pace_max: str | None = None
    target_hr_min: int | None = Field(default=None, ge=1, le=260)
    target_hr_max: int | None = Field(default=None, ge=1, le=260)
    target_rpe_min: int | None = Field(default=None, ge=1, le=10)
    target_rpe_max: int | None = Field(default=None, ge=1, le=10)
    guidance: str | None = None
    success_hint: str | None = None
    status: SessionStatus = SessionStatus.PLANNED
    actual_completed: bool | None = None
    actual_distance_km: float | None = Field(default=None, ge=0)
    actual_duration_min: float | None = Field(default=None, ge=0)
    actual_avg_pace: str | None = None
    actual_avg_hr: float | None = Field(default=None, ge=1, le=260)
    actual_rpe: int | None = Field(default=None, ge=1, le=10)
    actual_notes: str | None = None
    blocks: list[TrainingSessionBlockCreate] = Field(default_factory=list)

    @field_validator("day", mode="before")
    @classmethod
    def normalize_day(cls, value: str) -> str:
        if not isinstance(value, str):
            return value
        return value.strip().lower()


class TrainingSessionCreate(TrainingSessionBase):
    pass


class TrainingSessionRead(TrainingSessionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    linked_activity_id: int | None = None
    linked_activity: ActivityResponse | None = None
    target_pace_min_sec_per_km: int | None = None
    target_pace_max_sec_per_km: int | None = None
    actual_avg_pace_sec_per_km: int | None = None
    blocks: list[TrainingSessionBlockRead] = Field(default_factory=list)


class TrainingSessionWeekActivitiesResponse(BaseModel):
    session_id: int
    week_number: int
    week_start_date: date
    week_end_date: date
    activities: list[ActivityResponse] = Field(default_factory=list)


class WeeklyEvaluationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int | None = None
    week_id: int | None = None
    completion_rate: float | None = None
    total_distance_km: float | None = None
    planned_distance_km: float | None = None
    actual_distance_km: float | None = None
    avg_pace: float | None = None
    avg_compliance_score: float | None = None
    fatigue_score: float | None = None
    planned_session_count: int | None = None
    completed_session_count: int | None = None
    partial_session_count: int | None = None
    skipped_session_count: int | None = None
    skipped_key_session_count: int | None = None
    planned_load: float | None = None
    actual_load: float | None = None
    distance_completion_ratio: float | None = None
    load_completion_ratio: float | None = None
    trend: ProgressTrend | None = None
    risk_level: RiskLevel | None = None
    summary: str | None = None
    adaptation_recommendation: str | None = None
    key_findings: list[str] | None = None
    next_week_focus: str | None = None
    coach_note: str | None = None
    metrics_snapshot: dict | None = None
    llm_output: dict | None = None
    model: str | None = None
    generated_at: datetime | None = None
    is_stale: bool = False


class TrainingWeekBase(BaseModel):
    week_number: int = Field(ge=1)
    phase: TrainingPhase = TrainingPhase.BASE
    target_distance_km: float = Field(ge=0)
    actual_distance_km: float | None = Field(default=None, ge=0)
    focus: str | None = None
    notes: str | None = None
    adaptation_action: str | None = None
    adaptation_reason: str | None = None


class TrainingWeekCreate(TrainingWeekBase):
    sessions: list[TrainingSessionCreate] = Field(default_factory=list)


class TrainingWeekRead(TrainingWeekBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    sessions: list[TrainingSessionRead] = Field(default_factory=list)
    evaluation: WeeklyEvaluationRead | None = None


class TrainingPlanBase(BaseModel):
    user_id: int = Field(ge=1)
    goal: str = Field(min_length=1, max_length=50)
    goal_date: date
    duration_weeks: int = Field(ge=1, le=52)
    status: TrainingPlanStatus = TrainingPlanStatus.ACTIVE

    @field_validator("goal", mode="before")
    @classmethod
    def normalize_goal(cls, value: str) -> str:
        if not isinstance(value, str):
            return value
        return value.strip()


class TrainingPlanCreate(TrainingPlanBase):
    weeks: list[TrainingWeekCreate] = Field(default_factory=list)


class TrainingPlanRead(TrainingPlanBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    weeks: list[TrainingWeekRead] = Field(default_factory=list)


class TrainingPlanGenerateRequest(BaseModel):
    user_id: int = Field(description="ID user yang profile dan activity history-nya dipakai untuk generate plan.")
    goal: str = Field(min_length=1, max_length=50, description="Target utama plan, misalnya 5K, 10K, HM, atau FM.")
    goal_date: date = Field(description="Tanggal target event atau target pencapaian plan.")
    duration_weeks: int = Field(ge=1, le=52, description="Durasi plan dalam minggu.")
    analysis_window_days: int = Field(
        default=28,
        ge=7,
        le=365,
        description="Berapa hari riwayat aktivitas yang dipakai untuk membangun activity summary sebagai konteks plan.",
    )

    @field_validator("goal", mode="before")
    @classmethod
    def normalize_generate_goal(cls, value: str) -> str:
        if not isinstance(value, str):
            return value
        return value.strip()


class TrainingSessionUpdateRequest(BaseModel):
    status: SessionStatus | None = Field(default=None, description="planned, completed, skipped, atau partial.")
    actual_completed: bool | None = Field(default=None, description="Apakah sesi benar-benar dijalankan.")
    actual_distance_km: float | None = Field(default=None, ge=0)
    actual_duration_min: float | None = Field(default=None, ge=0)
    actual_avg_pace: str | None = Field(default=None, description="Pace rata-rata aktual, misalnya 6:10/km.")
    actual_avg_hr: float | None = Field(default=None, ge=1, le=260)
    actual_rpe: int | None = Field(default=None, ge=1, le=10)
    actual_notes: str | None = None
    use_planned_values_as_actual: bool = Field(
        default=False,
        description=(
            "Jika true, field aktual yang kosong akan diisi dari planned/target session. "
            "Cocok untuk demo tanpa perlu menunggu data Strava."
        ),
    )
    distance_ratio: float | None = Field(
        default=None,
        gt=0,
        le=2,
        description="Pengali terhadap planned_distance_km saat use_planned_values_as_actual=true.",
    )
    duration_ratio: float | None = Field(
        default=None,
        gt=0,
        le=2,
        description="Pengali terhadap planned_duration_min saat use_planned_values_as_actual=true.",
    )


class TrainingSessionAttachActivityRequest(BaseModel):
    status: SessionStatus | None = Field(
        default=None,
        description=(
            "Jika kosong, status akan diinfer otomatis dari rasio aktivitas aktual terhadap target sesi."
        ),
    )
    actual_rpe: int | None = Field(
        default=None,
        ge=1,
        le=10,
        description="Override RPE aktual. Jika kosong, sistem bisa menginfer dari target sesi.",
    )
    actual_notes: str | None = Field(
        default=None,
        description="Catatan tambahan yang akan disimpan bersama info aktivitas yang di-attach.",
    )
    infer_actual_rpe_from_target: bool = Field(
        default=True,
        description="Jika true dan actual_rpe kosong, sistem mengisi RPE dari target sesi.",
    )


class TrainingWeekGenerateSessionsRequest(BaseModel):
    force_regenerate: bool = Field(
        default=False,
        description="Jika true, sesi minggu tersebut akan digenerate ulang dan sesi planned lama diganti.",
    )


class TrainingWeekReviewGenerateRequest(BaseModel):
    force_regenerate: bool = Field(
        default=False,
        description="Jika true, review lama akan digenerate ulang meskipun belum stale.",
    )


TrainingSessionResponse = TrainingSessionRead
TrainingWeekResponse = TrainingWeekRead
TrainingPlanResponse = TrainingPlanRead
WeeklyEvaluationResponse = WeeklyEvaluationRead


class TrainingPlanGenerateResponse(BaseModel):
    model: str
    plan: TrainingPlanRead


class TrainingWeekGenerateSessionsResponse(BaseModel):
    model: str
    week: TrainingWeekRead


class TrainingWeekReviewGenerateResponse(BaseModel):
    model: str
    evaluation: WeeklyEvaluationRead
