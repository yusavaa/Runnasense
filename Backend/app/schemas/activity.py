from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class StravaBulkImportRequest(BaseModel):
    user_id: int
    access_token: str | None = None
    page: int = Field(default=1, ge=1)
    per_page: int = Field(default=10, ge=1, le=200)
    max_pages: int = Field(default=1, ge=1, le=20)
    include_splits: bool = True
    include_stream: bool = True


class ManualActivityCreate(BaseModel):
    user_id: int
    strava_activity_id: str | None = None
    name: str | None = None
    type: str | None = None
    distance: float
    moving_time: int
    elapsed_time: int | None = None
    start_date: datetime
    average_speed: float | None = None
    max_speed: float | None = None
    average_heartrate: float | None = None
    max_heartrate: float | None = None
    average_cadence: float | None = None
    total_elevation_gain: float | None = None
    map_polyline: str | None = None


class ActivityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    strava_activity_id: str | None = None
    name: str | None = None
    type: str | None = None
    distance: float
    moving_time: int
    elapsed_time: int | None = None
    start_date: datetime
    average_speed: float | None = None
    max_speed: float | None = None
    average_heartrate: float | None = None
    max_heartrate: float | None = None
    average_cadence: float | None = None
    total_elevation_gain: float | None = None
    map_polyline: str | None = None


class ActivitySplitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    activity_id: int
    split_index: int | None = None
    distance: float | None = None
    moving_time: int | None = None
    elapsed_time: int | None = None
    average_speed: float | None = None
    average_heartrate: float | None = None
    elevation_difference: float | None = None


class ActivityStreamResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    activity_id: int
    stream_data: dict[str, Any] | list[Any] | None = None


class ActivityTokenUsage(BaseModel):
    prompt_tokens: int
    context_tokens: int
    total_tokens: int
    estimation_method: str


class ActivityDetailResponse(ActivityResponse):
    splits: list[ActivitySplitResponse] = []
    stream: ActivityStreamResponse | None = None
    token_usage: ActivityTokenUsage | None = None


class ActivityTokenUsageComparisonResponse(BaseModel):
    raw_data: ActivityTokenUsage
    processed_data: ActivityTokenUsage
    token_delta: int
    reduction_percentage: float | None = None


class ActivitySummaryResponse(BaseModel):
    has_activity_data: bool
    analysis_window_days: int
    data_span_days: int
    has_sufficient_history: bool
    history_quality: str
    total_activities: int
    run_activities: int
    total_distance_km: float
    total_moving_time_minutes: float
    avg_runs_per_week: float
    avg_distance_per_run_km: float
    longest_run_km: float
    avg_pace_sec_per_km: float | None = None
    fastest_avg_pace_sec_per_km: float | None = None
    avg_heartrate: float | None = None
    avg_cadence: float | None = None
    active_weeks: int
    longest_break_days: int


class StravaBulkImportResponse(BaseModel):
    fetched_count: int
    created_count: int
    updated_count: int
    pages_processed: int
    splits_imported_count: int
    streams_imported_count: int
