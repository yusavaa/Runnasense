from __future__ import annotations

from typing import Any

from app.enums import SessionType, TargetType


def calculate_default_planned_load(session: Any) -> float | None:
    planned_load = _read_value(session, "planned_load")
    if planned_load is not None:
        return round(float(planned_load), 2)

    planned_distance_km = _read_value(session, "planned_distance_km")
    target_rpe_max = _read_value(session, "target_rpe_max")
    if planned_distance_km is not None and target_rpe_max is not None:
        return round(float(planned_distance_km) * float(target_rpe_max), 2)

    planned_duration_min = _read_value(session, "planned_duration_min")
    if planned_duration_min is not None and target_rpe_max is not None:
        return round(float(planned_duration_min) * (float(target_rpe_max) / 10.0), 2)

    return None


def calculate_actual_load(session: Any) -> float | None:
    actual_distance_km = _read_value(session, "actual_distance_km")
    actual_rpe = _read_value(session, "actual_rpe")
    if actual_distance_km is not None and actual_rpe is not None:
        return round(float(actual_distance_km) * float(actual_rpe), 2)

    actual_duration_min = _read_value(session, "actual_duration_min")
    if actual_duration_min is not None and actual_rpe is not None:
        return round(float(actual_duration_min) * (float(actual_rpe) / 10.0), 2)

    return None


def summarize_session_for_llm(session: Any) -> dict:
    session_type = _read_value(session, "session_type")
    blocks = list(_read_value(session, "blocks") or [])
    payload = {
        "day": _read_value(session, "day"),
        "session_type": session_type,
        "priority": _read_value(session, "priority"),
        "goal": _read_value(session, "goal"),
        "planned_distance_km": _read_value(session, "planned_distance_km"),
        "planned_duration_min": _read_value(session, "planned_duration_min"),
        "planned_load": calculate_default_planned_load(session),
        "target_pace_min": _read_value(session, "target_pace_min"),
        "target_pace_max": _read_value(session, "target_pace_max"),
        "target_hr_min": _read_value(session, "target_hr_min"),
        "target_hr_max": _read_value(session, "target_hr_max"),
        "target_rpe_min": _read_value(session, "target_rpe_min"),
        "target_rpe_max": _read_value(session, "target_rpe_max"),
        "guidance": _read_value(session, "guidance"),
        "success_hint": _read_value(session, "success_hint"),
    }

    if session_type in {SessionType.INTERVAL.value, SessionType.TEMPO_RUN.value, SessionType.PROGRESSION_RUN.value,
                        SessionType.HILL_REPEATS.value, SessionType.FARTLEK.value} and blocks:
        payload["blocks"] = [_summarize_block_for_llm(block) for block in blocks]

    return _compact_dict(payload)


def summarize_week_aggregates(week: Any) -> dict:
    sessions = list(_read_value(week, "sessions") or [])
    planned_distance = sum(float(_read_value(session, "planned_distance_km") or 0.0) for session in sessions)
    actual_distance = sum(float(_read_value(session, "actual_distance_km") or 0.0) for session in sessions)
    completed_count = sum(1 for session in sessions if _read_value(session, "status") == "completed")
    session_count = len([session for session in sessions if _read_value(session, "session_type") != SessionType.REST.value])
    planned_load = sum(float(calculate_default_planned_load(session) or 0.0) for session in sessions)
    actual_load = sum(float(calculate_actual_load(session) or 0.0) for session in sessions)

    completion_rate = round(completed_count / session_count, 2) if session_count else None

    return {
        "total_planned_distance_km": round(planned_distance, 1),
        "total_actual_distance_km": round(actual_distance, 1),
        "completion_rate": completion_rate,
        "total_planned_load": round(planned_load, 2),
        "total_actual_load": round(actual_load, 2),
    }


def _summarize_block_for_llm(block: Any) -> dict:
    target_type = _read_value(block, "target_type")
    target_value = _read_value(block, "target_value")
    target_text = _format_target_value(target_type, target_value)

    return _compact_dict(
        {
            "order": _read_value(block, "order_index"),
            "block_type": _read_value(block, "block_type"),
            "repeat_count": _read_value(block, "repeat_count"),
            "target": target_text,
            "pace_min": _read_value(block, "pace_min"),
            "pace_max": _read_value(block, "pace_max"),
            "hr_min": _read_value(block, "hr_min"),
            "hr_max": _read_value(block, "hr_max"),
            "rpe_min": _read_value(block, "rpe_min"),
            "rpe_max": _read_value(block, "rpe_max"),
            "notes": _read_value(block, "notes"),
        }
    )


def _format_target_value(target_type: str | None, target_value: float | None) -> str | None:
    if target_type is None or target_value is None:
        return None
    if target_type == TargetType.DISTANCE_M.value:
        return f"{int(target_value)} m"
    if target_type == TargetType.DISTANCE_KM.value:
        return f"{target_value:g} km"
    if target_type == TargetType.DURATION_SEC.value:
        return f"{int(target_value)} sec"
    if target_type == TargetType.DURATION_MIN.value:
        return f"{target_value:g} min"
    return str(target_value)


def _read_value(obj: Any, key: str):
    if isinstance(obj, dict):
        return obj.get(key)
    return getattr(obj, key, None)


def _compact_dict(payload: dict) -> dict:
    return {key: value for key, value in payload.items() if value not in (None, [], {}, "")}
