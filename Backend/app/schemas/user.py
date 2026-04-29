from datetime import datetime

from pydantic import BaseModel, ConfigDict


class UserCreate(BaseModel):
    strava_athlete_id: int
    username: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    sex: str | None = None


class UserUpdate(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    username: str | None = None
    sex: str | None = None


class UserProfileUpsert(BaseModel):
    age: int | None = None
    weight: float | None = None
    height: float | None = None
    max_heart_rate: int | None = None
    resting_heart_rate: int | None = None
    fitness_level: str | None = None
    running_days_per_week: int | None = None
    preferred_training_days: list[str] | None = None
    best_5k_time: int | None = None
    weekly_target_distance: float | None = None


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    age: int | None = None
    weight: float | None = None
    height: float | None = None
    max_heart_rate: int | None = None
    resting_heart_rate: int | None = None
    fitness_level: str | None = None
    running_days_per_week: int | None = None
    preferred_training_days: list[str] | None = None
    best_5k_time: int | None = None
    weekly_target_distance: float | None = None


class UserStatsResponse(BaseModel):
    total_runs: int
    total_distance_km: float
    active_streak_weeks: int


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    strava_athlete_id: int
    username: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    sex: str | None = None
    created_at: datetime | None = None
    has_strava_connection: bool = False


class UserDetailResponse(UserResponse):
    profile: UserProfileResponse | None = None
