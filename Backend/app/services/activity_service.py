from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.activity import Activity
from app.models.activity_split import ActivitySplit
from app.models.activity_stream import ActivityStream
from app.models.user import User
from app.schemas.activity import ManualActivityCreate, StravaBulkImportRequest
from app.services import auth_service

DEFAULT_STREAM_KEYS = [
    "time",
    "distance",
    "altitude",
    "velocity_smooth",
    "heartrate",
    "cadence",
    "temp",
    "grade_smooth"
]


def get_activity_by_strava_id(db: Session, strava_activity_id: str) -> Activity | None:
    stmt = select(Activity).where(Activity.strava_activity_id == strava_activity_id)
    return db.scalar(stmt)


def list_activities_by_user(
    db: Session,
    user_id: int,
    limit: int = 50,
    offset: int = 0,
) -> list[Activity]:
    stmt = (
        select(Activity)
        .where(Activity.user_id == user_id)
        .order_by(Activity.start_date.desc())
        .offset(offset)
        .limit(limit)
    )
    return list(db.scalars(stmt).all())


def list_activities_by_user_in_date_range(
    db: Session,
    *,
    user_id: int,
    start_date: date,
    end_date: date,
    limit: int = 50,
    run_only: bool = False,
) -> list[Activity]:
    start_at = datetime.combine(start_date, time.min)
    end_at = datetime.combine(end_date + timedelta(days=1), time.min)

    stmt = (
        select(Activity)
        .where(
            Activity.user_id == user_id,
            Activity.start_date >= start_at,
            Activity.start_date < end_at,
        )
        .order_by(Activity.start_date.desc())
        .limit(limit)
    )
    if run_only:
        stmt = stmt.where(Activity.type.ilike("run"))

    return list(db.scalars(stmt).all())


def get_activity_by_id(db: Session, activity_id: int) -> Activity | None:
    stmt = (
        select(Activity)
        .options(
            selectinload(Activity.splits),
            joinedload(Activity.stream),
            joinedload(Activity.user).joinedload(User.profile),
        )
        .where(Activity.id == activity_id)
    )
    return db.scalar(stmt)


def build_activity_summary(db: Session, user_id: int, period_days: int = 28) -> dict:
    end_at = datetime.utcnow()
    start_at = end_at - timedelta(days=period_days)

    stmt = (
        select(Activity)
        .where(Activity.user_id == user_id)
        .order_by(Activity.start_date.asc())
    )
    activities = list(db.scalars(stmt).all())

    window_activities = [
        activity for activity in activities if _normalize_datetime(activity.start_date) >= start_at
    ]
    run_activities = [
        activity for activity in window_activities if (activity.type or "").lower() == "run"
    ]

    if not run_activities:
        return {
            "has_activity_data": False,
            "analysis_window_days": period_days,
            "data_span_days": 0,
            "has_sufficient_history": False,
            "history_quality": "none",
            "total_activities": len(window_activities),
            "run_activities": 0,
            "total_distance_km": 0.0,
            "total_moving_time_minutes": 0.0,
            "avg_runs_per_week": 0.0,
            "avg_distance_per_run_km": 0.0,
            "longest_run_km": 0.0,
            "avg_pace_sec_per_km": None,
            "fastest_avg_pace_sec_per_km": None,
            "avg_heartrate": None,
            "avg_cadence": None,
            "active_weeks": 0,
            "longest_break_days": 0,
        }

    normalized_dates = [_normalize_datetime(activity.start_date) for activity in run_activities]
    first_run = normalized_dates[0]
    last_run = normalized_dates[-1]
    data_span_days = max(1, (last_run.date() - first_run.date()).days + 1)

    total_distance_km = sum(activity.distance for activity in run_activities) / 1000
    total_moving_time_seconds = sum(activity.moving_time for activity in run_activities)
    total_moving_time_minutes = total_moving_time_seconds / 60
    avg_distance_per_run_km = total_distance_km / len(run_activities)
    longest_run_km = max(activity.distance for activity in run_activities) / 1000

    effective_weeks = max(1.0, data_span_days / 7)
    avg_runs_per_week = len(run_activities) / effective_weeks

    pace_values = [
        activity.moving_time / (activity.distance / 1000)
        for activity in run_activities
        if activity.distance and activity.moving_time
    ]
    avg_pace_sec_per_km = (
        total_moving_time_seconds / total_distance_km if total_distance_km > 0 else None
    )
    fastest_avg_pace_sec_per_km = min(pace_values) if pace_values else None

    heartrate_values = [
        activity.average_heartrate for activity in run_activities if activity.average_heartrate is not None
    ]
    cadence_values = [
        activity.average_cadence for activity in run_activities if activity.average_cadence is not None
    ]

    active_weeks = len(
        {
            _normalize_datetime(activity.start_date).strftime("%G-%V")
            for activity in run_activities
        }
    )
    longest_break_days = _calculate_longest_break_days(normalized_dates)

    history_quality = _classify_history_quality(
        run_count=len(run_activities),
        data_span_days=data_span_days,
    )

    return {
        "has_activity_data": True,
        "analysis_window_days": period_days,
        "data_span_days": data_span_days,
        "has_sufficient_history": history_quality == "sufficient",
        "history_quality": history_quality,
        "total_activities": len(window_activities),
        "run_activities": len(run_activities),
        "total_distance_km": round(total_distance_km, 2),
        "total_moving_time_minutes": round(total_moving_time_minutes, 2),
        "avg_runs_per_week": round(avg_runs_per_week, 2),
        "avg_distance_per_run_km": round(avg_distance_per_run_km, 2),
        "longest_run_km": round(longest_run_km, 2),
        "avg_pace_sec_per_km": round(avg_pace_sec_per_km, 2)
        if avg_pace_sec_per_km is not None
        else None,
        "fastest_avg_pace_sec_per_km": round(fastest_avg_pace_sec_per_km, 2)
        if fastest_avg_pace_sec_per_km is not None
        else None,
        "avg_heartrate": round(sum(heartrate_values) / len(heartrate_values), 2)
        if heartrate_values
        else None,
        "avg_cadence": round(sum(cadence_values) / len(cadence_values), 2)
        if cadence_values
        else None,
        "active_weeks": active_weeks,
        "longest_break_days": longest_break_days,
    }


def build_user_running_stats(db: Session, user_id: int) -> dict:
    stmt = (
        select(Activity)
        .where(Activity.user_id == user_id)
        .order_by(Activity.start_date.asc())
    )
    activities = list(db.scalars(stmt).all())
    run_activities = [activity for activity in activities if (activity.type or "").lower() == "run"]

    if not run_activities:
        return {
            "total_runs": 0,
            "total_distance_km": 0.0,
            "active_streak_weeks": 0,
        }

    week_keys = sorted(
        {
            _normalize_datetime(activity.start_date).strftime("%G-%V")
            for activity in run_activities
        }
    )
    active_streak_weeks = _calculate_active_week_streak(week_keys)
    total_distance_km = round(sum(activity.distance for activity in run_activities) / 1000, 2)

    return {
        "total_runs": len(run_activities),
        "total_distance_km": total_distance_km,
        "active_streak_weeks": active_streak_weeks,
    }


def _parse_strava_datetime(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _normalize_datetime(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _calculate_longest_break_days(dates: list[datetime]) -> int:
    if len(dates) < 2:
        return 0

    longest_break = 0
    for previous, current in zip(dates, dates[1:]):
        break_days = max(0, (current.date() - previous.date()).days - 1)
        longest_break = max(longest_break, break_days)

    return longest_break


def _calculate_active_week_streak(week_keys: list[str]) -> int:
    if not week_keys:
        return 0

    latest_year, latest_week = (int(part) for part in week_keys[-1].split("-"))
    latest_anchor = datetime.fromisocalendar(latest_year, latest_week, 1)
    streak = 0

    week_key_set = set(week_keys)
    current_anchor = latest_anchor

    while current_anchor.strftime("%G-%V") in week_key_set:
        streak += 1
        current_anchor -= timedelta(days=7)

    return streak


def _classify_history_quality(run_count: int, data_span_days: int) -> str:
    if run_count == 0:
        return "none"
    if run_count < 6 or data_span_days < 14:
        return "limited"
    return "sufficient"


def _apply_activity_data(activity: Activity, user_id: int, data: dict) -> None:
    activity.user_id = user_id
    activity.strava_activity_id = str(data["id"])
    activity.name = data.get("name")
    activity.type = data.get("type")
    activity.distance = data["distance"]
    activity.moving_time = data["moving_time"]
    activity.elapsed_time = data.get("elapsed_time")
    activity.start_date = _parse_strava_datetime(data["start_date"])
    activity.average_speed = data.get("average_speed")
    activity.max_speed = data.get("max_speed")
    activity.average_heartrate = data.get("average_heartrate")
    activity.max_heartrate = data.get("max_heartrate")
    activity.average_cadence = data.get("average_cadence")
    activity.total_elevation_gain = data.get("total_elevation_gain")
    activity.map_polyline = (data.get("map") or {}).get("summary_polyline")


def _replace_activity_splits(activity: Activity, split_data: list[dict]) -> int:
    activity.splits.clear()

    for index, item in enumerate(split_data, start=1):
        activity.splits.append(
            ActivitySplit(
                split_index=item.get("split") or item.get("split_index") or index,
                distance=item.get("distance", 0),
                moving_time=item.get("moving_time", 0),
                elapsed_time=item.get("elapsed_time"),
                average_speed=item.get("average_speed", 0),
                average_heartrate=item.get("average_heartrate"),
                elevation_difference=item.get("elevation_difference", 0),
            )
        )

    return len(split_data)


def _upsert_activity_stream(activity: Activity, stream_data: dict) -> int:
    if activity.stream is None:
        activity.stream = ActivityStream(stream_data=stream_data)
    else:
        activity.stream.stream_data = stream_data

    return 1 if stream_data else 0


def import_strava_activities(db: Session, payload: StravaBulkImportRequest) -> dict:
    created_count = 0
    updated_count = 0
    fetched_count = 0
    pages_processed = 0
    splits_imported_count = 0
    streams_imported_count = 0
    stream_keys = DEFAULT_STREAM_KEYS

    for current_page in range(payload.page, payload.page + payload.max_pages):
        activities = auth_service.get_activities(
            access_token=payload.access_token,
            page=current_page,
            per_page=payload.per_page,
        )
        pages_processed += 1
        fetched_count += len(activities)

        for item in activities:
            strava_activity_id = str(item["id"])
            activity = get_activity_by_strava_id(db, strava_activity_id)

            if activity is None:
                activity = Activity()
                db.add(activity)
                created_count += 1
            else:
                updated_count += 1

            _apply_activity_data(activity, payload.user_id, item)
            db.flush()

            if payload.include_splits:
                detail = auth_service.get_activity_detail(payload.access_token, item["id"])
                split_data = detail.get("splits_metric") or detail.get("splits_standard") or []
                splits_imported_count += _replace_activity_splits(activity, split_data)

            if payload.include_stream:
                stream_data = auth_service.get_activity_streams(
                    access_token=payload.access_token,
                    activity_id=item["id"],
                    keys=stream_keys,
                )
                streams_imported_count += _upsert_activity_stream(activity, stream_data)

        db.commit()

        if len(activities) < payload.per_page:
            break

    return {
        "fetched_count": fetched_count,
        "created_count": created_count,
        "updated_count": updated_count,
        "pages_processed": pages_processed,
        "splits_imported_count": splits_imported_count,
        "streams_imported_count": streams_imported_count,
    }


def create_manual_activity(db: Session, payload: ManualActivityCreate) -> Activity:
    activity = Activity(**payload.model_dump())
    db.add(activity)
    db.commit()
    db.refresh(activity)
    return activity
