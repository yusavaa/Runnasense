from pydantic import BaseModel, ConfigDict, field_validator


class ActivityAnalysisGeneralInfo(BaseModel):
    name: str
    type: str
    distance: str
    moving_time: str
    elapsed_time: str
    start_date: str
    avg_pace: str
    avg_hr: str
    avg_cadence: str
    total_elevation_gain: str


class ActivityAnalysisRunProfile(BaseModel):
    run_structure: str
    segmentation_method: str
    comparison_basis: str
    reason: str


class ActivityAnalysisSegment(BaseModel):
    label: str
    phase_type: str
    distance: str | None = None
    moving_time: str | None = None
    elapsed_time: str | None = None
    avg_pace: str | None = None
    avg_hr: str | None = None
    max_hr: str | None = None
    avg_cadence: str | None = None
    elevation_difference: str | None = None
    hr_end: str | None = None


class ActivityAnalysisHeartRateZone(BaseModel):
    zone: str
    range: str
    time_percentage: str


class ActivityAnalysisHeartRateZoneSummary(BaseModel):
    method: str
    reference: str
    zones: list[ActivityAnalysisHeartRateZone]


class ActivityHeartRateZoneChartItem(BaseModel):
    zone: str
    zone_key: str
    range_label: str
    lower_percent: int
    upper_percent: int
    lower_bpm: int | None = None
    upper_bpm: int | None = None
    time_percentage: float
    time_seconds: int
    time_minutes: float


class ActivityHeartRateZoneChartResponse(BaseModel):
    method: str
    reference: str
    total_tracked_seconds: int
    zones: list[ActivityHeartRateZoneChartItem]


class ActivityAnalysisDetectorOccurrence(BaseModel):
    start_minute: int
    end_minute: int
    duration_minutes: int
    window_count: int
    explanation: str
    evidence: dict[str, str]


class ActivityAnalysisDetector(BaseModel):
    type: str
    occurrence_count: int
    occurrences: list[ActivityAnalysisDetectorOccurrence]


class ActivityAnalysisLLMContext(BaseModel):
    general_info: ActivityAnalysisGeneralInfo
    heart_rate_zones: ActivityAnalysisHeartRateZoneSummary
    run_profile: ActivityAnalysisRunProfile
    segments: list[ActivityAnalysisSegment]
    detectors: list[ActivityAnalysisDetector]


class ActivityAnalysisTokenUsage(BaseModel):
    prompt_tokens: int
    context_tokens: int
    total_tokens: int
    estimation_method: str


class ActivityAnalysisContextResponse(BaseModel):
    prompt: str
    context: ActivityAnalysisLLMContext
    token_usage: ActivityAnalysisTokenUsage
    cv: float | None = None


class ActivityAnalyzeRequest(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "include_context": False,
            }
        }
    )

    model: str | None = None
    include_context: bool = False

    @field_validator("model", mode="before")
    @classmethod
    def normalize_model(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            return value

        normalized = value.strip()
        if not normalized or normalized.lower() == "string":
            return None

        return normalized


class ActivityAnalyzeResponse(BaseModel):
    model: str
    raw_output: str
    parsed_output: dict
    context: ActivityAnalysisLLMContext | None = None
