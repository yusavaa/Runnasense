from datetime import datetime

from app.models.activity import Activity
from app.prompts import generate_activity_analysis_prompt
from app.services import llm_service
from app.services.run_stream_detector import detect_run_phenomena


UNKNOWN_VALUE = "tidak tersedia"
UNSTEADY_RUN_CV_THRESHOLD = 0.3
INTERVAL_KEYWORDS = ("interval", "repetition", "repeat", "reps", "sprint", "fartlek")
MAX_HR_ZONE_BANDS = (
    ("Recovery", 50, 60),
    ("Endurance", 60, 70),
    ("Tempo", 70, 80),
    ("Threshold", 80, 90),
    ("Anaerobic", 90, 110),
)
RESERVE_HR_ZONE_BANDS = (
    ("Recovery", 50, 59),
    ("Endurance", 59, 74),
    ("Tempo", 74, 84),
    ("Threshold", 84, 88),
    ("Anaerobic", 88, 110),
)


def build_activity_analysis_context(activity: Activity) -> dict:
    velocity_stream = _build_velocity_stream_context(activity)
    interval_segments = _build_work_rest_segments(activity, velocity_stream)
    steady_segments = _build_km_segments(activity, velocity_stream)
    cv = _calculate_activity_velocity_cv(velocity_stream)

    if interval_segments and cv is not None and cv > UNSTEADY_RUN_CV_THRESHOLD:
        run_profile = _build_run_profile(
            run_structure="unsteady_run",
            segmentation_method="segmentasi work phase dan rest phase",
            comparison_basis=(
                "Bandingkan kualitas setiap work phase dan lihat seberapa cepat pemulihan pada rest phase"
            ),
            reason=(
                "Pola velocity stream menunjukkan fase kerja dan recovery berulang, "
                f"dan CV velocity aktivitas ({cv:.3f}) melebihi ambang {UNSTEADY_RUN_CV_THRESHOLD:.1f}."
            ),
        )
        segments = interval_segments
    else:
        fallback_reason = "Aktivitas dibaca sebagai steady run sehingga dibandingkan per 1 km."
        if _name_suggests_interval(activity):
            fallback_reason = (
                "Nama aktivitas mengarah ke interval, tetapi data stream belum cukup untuk "
                "membentuk work/rest phase, jadi fallback ke segmentasi per 1 km."
            )
        elif interval_segments and cv is not None:
            fallback_reason = (
                "Pola work/rest terdeteksi, tetapi CV velocity aktivitas "
                f"({cv:.3f}) tidak melebihi ambang {UNSTEADY_RUN_CV_THRESHOLD:.1f}, "
                "jadi aktivitas tetap dibaca sebagai steady run."
            )
        run_profile = _build_run_profile(
            run_structure="steady_run",
            segmentation_method="segmentasi per 1 km",
            comparison_basis=(
                "Bandingkan konsistensi pace, heart rate, dan perubahan elevasi antar segmen 1 km"
            ),
            reason=fallback_reason,
        )
        segments = steady_segments

    llm_context = {
        "general_info": _build_general_info(activity),
        "heart_rate_zones": _build_heart_rate_zone_summary(activity, velocity_stream),
        "run_profile": run_profile,
        "segments": segments,
        "detectors": _build_detector_context(velocity_stream),
    }

    llm_prompt = generate_activity_analysis_prompt()
    token_usage = llm_service.estimate_prompt_context_tokens(
        prompt=llm_prompt,
        context=llm_context,
    )

    return {
        "llm_prompt": llm_prompt,
        "llm_context": llm_context,
        "token_usage": token_usage,
        "cv": cv,
    }


def build_public_activity_context(context: dict) -> dict:
    return {
        "prompt": context["llm_prompt"],
        "context": context["llm_context"],
        "token_usage": context["token_usage"],
        "cv": context["cv"],
    }


def build_activity_heart_rate_zone_chart(activity: Activity) -> dict:
    velocity_stream = _build_velocity_stream_context(activity)
    return _build_heart_rate_zone_metrics(activity, velocity_stream)


def build_raw_activity_detail_token_usage(
    *,
    raw_activity_detail: dict,
    model: str | None = None,
) -> dict:
    return llm_service.estimate_prompt_context_tokens(
        prompt="",
        context=raw_activity_detail,
        model=model,
    )

def build_activity_token_usage_comparison(
    *,
    raw_activity_detail: dict,
    analysis_context: dict,
    model: str | None = None,
) -> dict:
    raw_usage = build_raw_activity_detail_token_usage(
        raw_activity_detail=raw_activity_detail,
        model=model,
    )
    processed_usage = llm_service.estimate_prompt_context_tokens(
        prompt="",
        context=analysis_context["llm_context"],
        model=model,
    )

    token_delta = raw_usage["total_tokens"] - processed_usage["total_tokens"]
    reduction_percentage = None
    if raw_usage["total_tokens"] > 0:
        reduction_percentage = round((token_delta / raw_usage["total_tokens"]) * 100, 1)

    return {
        "raw_data": raw_usage,
        "processed_data": processed_usage,
        "token_delta": token_delta,
        "reduction_percentage": reduction_percentage,
    }


def _build_general_info(activity: Activity) -> dict:
    avg_pace = _calculate_pace_sec_per_km(activity.distance, activity.moving_time)

    return {
        "name": _string_value(activity.name),
        "type": _string_value(activity.type),
        "distance": _format_distance_km(activity.distance),
        "moving_time": _format_duration(activity.moving_time),
        "elapsed_time": _format_duration(activity.elapsed_time),
        "start_date": _format_datetime(activity.start_date),
        "avg_pace": _format_pace(avg_pace),
        "avg_hr": _format_heartrate(activity.average_heartrate),
        "avg_cadence": _format_cadence(activity.average_cadence),
        "total_elevation_gain": _format_elevation(activity.total_elevation_gain),
    }


def _build_run_profile(
    *,
    run_structure: str,
    segmentation_method: str,
    comparison_basis: str,
    reason: str,
) -> dict:
    return {
        "run_structure": run_structure,
        "segmentation_method": segmentation_method,
        "comparison_basis": comparison_basis,
        "reason": reason,
    }


def _build_detector_context(velocity_stream: dict) -> list[dict]:
    stream_points = _build_detector_stream_points(velocity_stream)
    detector_result = detect_run_phenomena(stream_points)
    detectors = detector_result.get("detectors") or []

    formatted_detectors = []
    for detector in detectors:
        occurrences = []
        for occurrence in detector.get("occurrences") or []:
            occurrences.append(
                {
                    "start_minute": int(occurrence.get("start_minute") or 0),
                    "end_minute": int(occurrence.get("end_minute") or 0),
                    "duration_minutes": int(occurrence.get("duration_minutes") or 0),
                    "window_count": int(occurrence.get("window_count") or 0),
                    "explanation": _string_value(occurrence.get("explanation")),
                    "evidence": _format_detector_evidence(occurrence.get("evidence") or {}),
                }
            )

        formatted_detectors.append(
            {
                "type": _string_value(detector.get("type")),
                "occurrence_count": int(detector.get("occurrence_count") or 0),
                "occurrences": occurrences,
            }
        )

    return formatted_detectors


def _build_detector_stream_points(velocity_stream: dict) -> list[dict]:
    times = velocity_stream.get("time") or []
    heartrates = velocity_stream.get("heartrate") or []
    cadences = velocity_stream.get("cadence") or []
    distances = velocity_stream.get("distance") or []
    speeds = velocity_stream.get("velocity_smooth") or []
    altitudes = velocity_stream.get("altitude") or []

    available_lengths = [
        len(series)
        for series in (times, distances, speeds)
        if series
    ]
    if not available_lengths:
        return []

    stream_length = min(available_lengths)
    points = []
    for index in range(stream_length):
        point = {
            "timestamp_sec": times[index],
            "heart_rate": heartrates[index] if index < len(heartrates) else None,
            "pace_sec_per_km": _speed_to_pace_sec_per_km(speeds[index]) if index < len(speeds) else None,
            "cadence_spm": _stream_cadence_to_spm(cadences[index]) if index < len(cadences) else None,
            "elevation_m": altitudes[index] if index < len(altitudes) else None,
            "distance_m": distances[index],
        }
        points.append(point)

    return points


def _format_detector_evidence(evidence: dict) -> dict[str, str]:
    formatted = {}
    for key, value in evidence.items():
        if value is None:
            continue
        if key == "avg_hr_bpm" or key == "hr_change_vs_baseline":
            formatted[key] = _format_signed_bpm(value) if "change" in key else _format_heartrate(value)
        elif key == "avg_pace_sec_per_km":
            formatted[key] = _format_pace(value)
        elif key == "pace_change_vs_baseline_sec":
            formatted[key] = _format_signed_seconds_per_km(value)
        elif key == "avg_grade_pct":
            formatted[key] = _format_signed_percentage(value, decimals=1, with_plus=False)
        elif key == "avg_cadence_spm":
            formatted[key] = _format_stream_cadence(value)
        elif key == "efficiency_change_pct" or key == "effort_cost_change_pct":
            formatted[key] = _format_signed_percentage(value, decimals=1, with_plus=True)
        else:
            formatted[key] = str(value)
    return formatted


def _build_heart_rate_zone_summary(activity: Activity, velocity_stream: dict) -> dict:
    zone_metrics = _build_heart_rate_zone_metrics(activity, velocity_stream)
    zones = [
        {
            "zone": zone["zone"],
            "range": zone["range_label"],
            "time_percentage": _format_percentage(zone["time_percentage"]),
        }
        for zone in zone_metrics["zones"]
    ]
    return {
        "method": zone_metrics["method"],
        "reference": zone_metrics["reference"],
        "zones": zones,
    }


def _build_heart_rate_zone_metrics(activity: Activity, velocity_stream: dict) -> dict:
    heartrates = velocity_stream.get("heartrate") or []
    times = velocity_stream.get("time") or []
    resolved = _resolve_heart_rate_zone_config(activity)
    if resolved is None:
        return {
            "method": UNKNOWN_VALUE,
            "reference": "Zona HR tidak dapat dihitung karena profil belum memiliki max heart rate.",
            "total_tracked_seconds": 0,
            "zones": [],
        }

    aggregation = _aggregate_heart_rate_zone_stats(
        heartrates=heartrates,
        times=times,
        zone_bands=resolved["zone_bands"],
        zone_classifier=resolved["zone_classifier"],
    )
    if aggregation["total_weight"] <= 0:
        return {
            "method": resolved["method"],
            "reference": (
                f'{resolved["reference"]} Namun stream heartrate tidak cukup untuk menghitung distribusi zona.'
            ),
            "total_tracked_seconds": 0,
            "zones": [],
        }

    zones = []
    for zone_label, lower_bound, upper_bound in resolved["zone_bands"]:
        zone_key = _zone_key(zone_label)
        range_metadata = _build_zone_range_metadata(
            method=resolved["method"],
            lower_percent=lower_bound,
            upper_percent=upper_bound,
            max_hr=resolved["max_hr"],
            resting_hr=resolved["resting_hr"],
        )
        zone_seconds = aggregation["zone_totals"].get(zone_key, 0.0)
        zones.append(
            {
                "zone": zone_label,
                "zone_key": zone_key,
                "range_label": range_metadata["range_label"],
                "lower_percent": lower_bound,
                "upper_percent": upper_bound - 1,
                "lower_bpm": range_metadata["lower_bpm"],
                "upper_bpm": range_metadata["upper_bpm"],
                "time_percentage": round(aggregation["distribution"].get(zone_key, 0.0), 1),
                "time_seconds": int(round(zone_seconds)),
                "time_minutes": round(zone_seconds / 60.0, 2),
            }
        )

    return {
        "method": resolved["method"],
        "reference": resolved["reference"],
        "total_tracked_seconds": int(round(aggregation["total_weight"])),
        "zones": zones,
    }


def _resolve_heart_rate_zone_config(activity: Activity) -> dict | None:
    profile = activity.user.profile if activity.user else None
    max_hr = getattr(profile, "max_heart_rate", None)
    resting_hr = getattr(profile, "resting_heart_rate", None)

    if max_hr and resting_hr and max_hr > resting_hr:
        zone_bands = RESERVE_HR_ZONE_BANDS
        return {
            "method": "heart_rate_reserve",
            "zone_bands": zone_bands,
            "reference": (
                f"Metode heart rate reserve dipakai karena profil memiliki max HR {max_hr} bpm "
                f"dan resting HR {resting_hr} bpm. Batas zona dihitung dengan rumus "
                f"resting HR + intensitas x (max HR - resting HR)."
            ),
            "max_hr": max_hr,
            "resting_hr": resting_hr,
            "zone_classifier": lambda hr: _classify_zone_key_by_hrr(
                heartrate=hr,
                max_hr=max_hr,
                resting_hr=resting_hr,
                zone_bands=zone_bands,
            ),
        }

    if max_hr:
        zone_bands = MAX_HR_ZONE_BANDS
        return {
            "method": "max_heart_rate",
            "zone_bands": zone_bands,
            "reference": f"Metode max heart rate dipakai karena profil hanya memiliki max HR {max_hr} bpm.",
            "max_hr": max_hr,
            "resting_hr": None,
            "zone_classifier": lambda hr: _classify_zone_key_by_max_hr(
                heartrate=hr,
                max_hr=max_hr,
                zone_bands=zone_bands,
            ),
        }

    return None


def _build_zone_range_metadata(
    *,
    method: str,
    lower_percent: int,
    upper_percent: int,
    max_hr: int | None,
    resting_hr: int | None,
) -> dict:
    if method == "heart_rate_reserve" and max_hr is not None and resting_hr is not None:
        lower_bpm = round(_hrr_target_bpm(lower_percent, max_hr, resting_hr))
        upper_bpm = round(_hrr_target_bpm(upper_percent, max_hr, resting_hr))
        return {
            "lower_bpm": lower_bpm,
            "upper_bpm": upper_bpm,
            "range_label": _format_hrr_zone_range(
                lower_percent=lower_percent,
                upper_percent=upper_percent,
                max_hr=max_hr,
                resting_hr=resting_hr,
            ),
        }

    if max_hr is not None:
        lower_bpm = round(_max_hr_target_bpm(lower_percent, max_hr))
        upper_bpm = round(_max_hr_target_bpm(upper_percent, max_hr))
        return {
            "lower_bpm": lower_bpm,
            "upper_bpm": upper_bpm,
            "range_label": _format_max_hr_zone_range(
                lower_percent=lower_percent,
                upper_percent=upper_percent,
                max_hr=max_hr,
            ),
        }

    return {
        "lower_bpm": None,
        "upper_bpm": None,
        "range_label": f"{lower_percent}%-{upper_percent - 1}%",
    }


def _build_km_segments(activity: Activity, velocity_stream: dict) -> list[dict]:
    sorted_splits = sorted(activity.splits, key=lambda item: item.split_index or 0)
    cadence_by_split = _build_split_cadence_lookup(sorted_splits, velocity_stream)
    if not sorted_splits:
        return [
            {
                "label": "Sesi penuh",
                "phase_type": "km_segment",
                "distance": _format_distance_km(activity.distance),
                "moving_time": _format_duration(activity.moving_time),
                "elapsed_time": _format_duration(activity.elapsed_time),
                "avg_pace": _format_pace(_calculate_pace_sec_per_km(activity.distance, activity.moving_time)),
                "avg_hr": _format_heartrate(activity.average_heartrate),
                "max_hr": None,
                "avg_cadence": _format_cadence(activity.average_cadence),
                "elevation_difference": _format_elevation(activity.total_elevation_gain),
                "hr_end": None,
            }
        ]

    segments = []
    for split in sorted_splits:
        avg_pace = _calculate_pace_sec_per_km(split.distance, split.moving_time)
        segments.append(
            {
                "label": f"KM {split.split_index or '?'}",
                "phase_type": "km_segment",
                "distance": _format_distance_km(split.distance),
                "moving_time": _format_duration(split.moving_time),
                "elapsed_time": _format_duration(split.elapsed_time),
                "avg_pace": _format_pace(avg_pace),
                "avg_hr": _format_heartrate(split.average_heartrate),
                "max_hr": None,
                "avg_cadence": _format_optional_cadence(cadence_by_split.get(split.split_index)),
                "elevation_difference": _format_elevation_difference(split.elevation_difference),
                "hr_end": None,
            }
        )
    return segments


def _build_work_rest_segments(activity: Activity, velocity_stream: dict) -> list[dict]:
    speeds = velocity_stream.get("velocity_smooth") or []
    heartrates = velocity_stream.get("heartrate") or []
    cadences = velocity_stream.get("cadence") or []
    times = velocity_stream.get("time") or []
    distances = velocity_stream.get("distance") or []

    if len(speeds) < 30:
        return []

    sample_sec = _estimate_sample_sec(activity, times, speeds)
    samples_per_block = max(1, round(20 / sample_sec))

    blocks = []
    for start in range(0, len(speeds), samples_per_block):
        speed_chunk = speeds[start : start + samples_per_block]
        if not speed_chunk:
            continue
        hr_chunk = heartrates[start : start + len(speed_chunk)] if heartrates else []
        cadence_chunk = cadences[start : start + len(speed_chunk)] if cadences else []
        distance_chunk = distances[start : start + len(speed_chunk)] if distances else []
        distance_delta = None
        if distance_chunk:
            distance_delta = distance_chunk[-1] - distance_chunk[0]
            if distance_delta < 0:
                distance_delta = None

        blocks.append(
            {
                "avg_speed": sum(speed_chunk) / len(speed_chunk),
                "duration_s": len(speed_chunk) * sample_sec,
                "distance_m": distance_delta,
                "hr_avg": _avg(hr_chunk),
                "hr_max": max(hr_chunk) if hr_chunk else None,
                "hr_end": hr_chunk[-1] if hr_chunk else None,
                "cadence_avg": _avg(cadence_chunk),
            }
        )

    if len(blocks) < 6:
        return []

    block_speeds = [block["avg_speed"] for block in blocks]
    baseline_speed = _quantile(block_speeds, 0.35)
    average_speed = _avg(block_speeds) or 0.0
    work_threshold = max(baseline_speed * 1.10, average_speed * 1.05)
    rest_threshold = baseline_speed * 1.02

    states = []
    for block in blocks:
        speed = block["avg_speed"]
        if speed >= work_threshold:
            states.append("work_phase")
        elif speed <= rest_threshold:
            states.append("rest_phase")
        else:
            states.append("steady")

    merged = _compress_segment_blocks(states, blocks)
    meaningful = []
    for item in merged:
        if item["phase_type"] == "work_phase" and item["duration_s"] >= 45:
            meaningful.append(item)
        elif item["phase_type"] == "rest_phase" and item["duration_s"] >= 30:
            meaningful.append(item)

    work_count = sum(1 for item in meaningful if item["phase_type"] == "work_phase")
    rest_count = sum(1 for item in meaningful if item["phase_type"] == "rest_phase")
    if work_count < 2 or rest_count < 1:
        return []

    segments = []
    work_index = 0
    rest_index = 0
    for item in meaningful:
        if item["phase_type"] == "work_phase":
            work_index += 1
            label = f"Work {work_index}"
        else:
            rest_index += 1
            label = f"Rest {rest_index}"

        segments.append(
            {
                "label": label,
                "phase_type": item["phase_type"],
                "distance": _format_distance_phase(item["distance_m"]),
                "moving_time": _format_duration(item["duration_s"]),
                "elapsed_time": None,
                "avg_pace": _format_speed_as_pace(item["avg_speed"]),
                "avg_hr": _format_heartrate(item["hr_avg"]),
                "max_hr": _format_heartrate(item["hr_max"]) if item["phase_type"] == "work_phase" else None,
                "avg_cadence": _format_optional_cadence(item["cadence_avg"]),
                "elevation_difference": None,
                "hr_end": _format_heartrate(item["hr_end"]) if item["phase_type"] == "rest_phase" else None,
            }
        )

    return segments


def _build_velocity_stream_context(activity: Activity) -> dict:
    stream_data = activity.stream.stream_data if activity.stream else {}
    if not isinstance(stream_data, dict):
        stream_data = {}

    return {
        "time": _extract_stream_series(stream_data, "time"),
        "distance": _extract_stream_series(stream_data, "distance"),
        "altitude": _extract_stream_series(stream_data, "altitude"),
        "velocity_smooth": _extract_stream_series(stream_data, "velocity_smooth"),
        "heartrate": _extract_stream_series(stream_data, "heartrate"),
        "cadence": _extract_stream_series(stream_data, "cadence"),
    }


def _aggregate_heart_rate_zones(
    *,
    heartrates: list[float],
    times: list[float],
    zone_bands: tuple[tuple[str, int, int], ...],
    zone_classifier,
) -> dict[str, float]:
    return _aggregate_heart_rate_zone_stats(
        heartrates=heartrates,
        times=times,
        zone_bands=zone_bands,
        zone_classifier=zone_classifier,
    )["distribution"]


def _aggregate_heart_rate_zone_stats(
    *,
    heartrates: list[float],
    times: list[float],
    zone_bands: tuple[tuple[str, int, int], ...],
    zone_classifier,
) -> dict[str, object]:
    if not heartrates:
        return {
            "distribution": {},
            "zone_totals": {_zone_key(label): 0.0 for label, _, _ in zone_bands},
            "total_weight": 0.0,
        }

    zone_totals = {_zone_key(label): 0.0 for label, _, _ in zone_bands}
    total_weight = 0.0

    stream_length = len(heartrates)
    if len(times) >= 2:
        stream_length = min(len(heartrates), len(times))

    for index in range(stream_length):
        heartrate = heartrates[index]
        if heartrate is None or heartrate <= 0:
            continue

        weight = _heart_rate_sample_weight(times, index)
        if weight <= 0:
            continue

        zone_key = zone_classifier(heartrate)
        if zone_key is None:
            continue

        zone_totals[zone_key] += weight
        total_weight += weight

    if total_weight <= 0:
        return {
            "distribution": {},
            "zone_totals": zone_totals,
            "total_weight": 0.0,
        }

    distribution = {
        zone_key: (zone_weight / total_weight) * 100
        for zone_key, zone_weight in zone_totals.items()
    }
    return {
        "distribution": distribution,
        "zone_totals": zone_totals,
        "total_weight": total_weight,
    }


def _heart_rate_sample_weight(times: list[float], index: int) -> float:
    if len(times) < 2:
        return 1.0
    if index == 0:
        delta = times[1] - times[0]
    elif index < len(times):
        delta = times[index] - times[index - 1]
    else:
        return 0.0
    return delta if delta > 0 else 0.0


def _classify_zone_key_by_hrr(
    *,
    heartrate: float | None,
    max_hr: int,
    resting_hr: int,
    zone_bands: tuple[tuple[str, int, int], ...],
) -> str | None:
    if heartrate is None or max_hr <= resting_hr:
        return None

    zone_boundaries = [
        (
            zone_label,
            _hrr_target_bpm(lower_bound, max_hr, resting_hr),
            _hrr_target_bpm(upper_bound, max_hr, resting_hr),
        )
        for zone_label, lower_bound, upper_bound in zone_bands
    ]

    if heartrate < zone_boundaries[0][1]:
        return _zone_key(zone_boundaries[0][0])

    for zone_label, lower_hr, upper_hr in zone_boundaries:
        if lower_hr <= heartrate < upper_hr:
            return _zone_key(zone_label)

    return _zone_key(zone_boundaries[-1][0])


def _classify_zone_key_by_max_hr(
    *,
    heartrate: float | None,
    max_hr: int,
    zone_bands: tuple[tuple[str, int, int], ...],
) -> str | None:
    if heartrate is None or max_hr <= 0:
        return None

    zone_boundaries = [
        (
            zone_label,
            _max_hr_target_bpm(lower_bound, max_hr),
            _max_hr_target_bpm(upper_bound, max_hr),
        )
        for zone_label, lower_bound, upper_bound in zone_bands
    ]

    if heartrate < zone_boundaries[0][1]:
        return _zone_key(zone_boundaries[0][0])

    for zone_label, lower_hr, upper_hr in zone_boundaries:
        if lower_hr <= heartrate < upper_hr:
            return _zone_key(zone_label)

    return _zone_key(zone_boundaries[-1][0])


def _zone_key(zone_label: str) -> str:
    return zone_label.lower().replace(" ", "_")


def _hrr_target_bpm(intensity_percent: int, max_hr: int, resting_hr: int) -> float:
    return resting_hr + ((intensity_percent / 100) * (max_hr - resting_hr))


def _max_hr_target_bpm(intensity_percent: int, max_hr: int) -> float:
    return (intensity_percent / 100) * max_hr


def _format_hrr_zone_range(
    *,
    lower_percent: int,
    upper_percent: int,
    max_hr: int,
    resting_hr: int,
) -> str:
    lower_bpm = round(_hrr_target_bpm(lower_percent, max_hr, resting_hr))
    upper_bpm = round(_hrr_target_bpm(upper_percent, max_hr, resting_hr))
    return f"{lower_percent}%-{upper_percent - 1}% HRR ({lower_bpm}-{upper_bpm} bpm)"


def _format_max_hr_zone_range(
    *,
    lower_percent: int,
    upper_percent: int,
    max_hr: int,
) -> str:
    lower_bpm = round(_max_hr_target_bpm(lower_percent, max_hr))
    upper_bpm = round(_max_hr_target_bpm(upper_percent, max_hr))
    return f"{lower_percent}%-{upper_percent - 1}% max HR ({lower_bpm}-{upper_bpm} bpm)"


def _extract_stream_series(stream_data: dict, key: str) -> list[float]:
    value = stream_data.get(key)
    if isinstance(value, dict):
        data = value.get("data")
        if isinstance(data, list):
            return [float(item) for item in data if item is not None]
    if isinstance(value, list):
        return [float(item) for item in value if item is not None]
    return []


def _compress_segment_blocks(states: list[str], blocks: list[dict]) -> list[dict]:
    merged = []
    for index, state in enumerate(states):
        block = blocks[index]
        if merged and merged[-1]["phase_type"] == state:
            merged[-1]["duration_s"] += block["duration_s"]
            merged[-1]["distance_m"] = _sum_optional(merged[-1]["distance_m"], block["distance_m"])
            merged[-1]["speed_weighted_sum"] += block["avg_speed"] * block["duration_s"]
            merged[-1]["speed_weight"] += block["duration_s"]
            merged[-1]["hr_weighted_sum"] += (block["hr_avg"] or 0.0) * block["duration_s"]
            if block["hr_avg"] is not None:
                merged[-1]["hr_weight"] += block["duration_s"]
            merged[-1]["cadence_weighted_sum"] += (block["cadence_avg"] or 0.0) * block["duration_s"]
            if block["cadence_avg"] is not None:
                merged[-1]["cadence_weight"] += block["duration_s"]
            merged[-1]["hr_max"] = _max_optional(merged[-1]["hr_max"], block["hr_max"])
            if block["hr_end"] is not None:
                merged[-1]["hr_end"] = block["hr_end"]
            continue

        merged.append(
            {
                "phase_type": state,
                "duration_s": block["duration_s"],
                "distance_m": block["distance_m"],
                "speed_weighted_sum": block["avg_speed"] * block["duration_s"],
                "speed_weight": block["duration_s"],
                "hr_weighted_sum": (block["hr_avg"] or 0.0) * block["duration_s"],
                "hr_weight": block["duration_s"] if block["hr_avg"] is not None else 0.0,
                "cadence_weighted_sum": (block["cadence_avg"] or 0.0) * block["duration_s"],
                "cadence_weight": block["duration_s"] if block["cadence_avg"] is not None else 0.0,
                "hr_max": block["hr_max"],
                "hr_end": block["hr_end"],
            }
        )

    normalized = []
    for item in merged:
        normalized.append(
            {
                "phase_type": item["phase_type"],
                "duration_s": item["duration_s"],
                "distance_m": item["distance_m"],
                "avg_speed": item["speed_weighted_sum"] / item["speed_weight"]
                if item["speed_weight"] > 0
                else None,
                "hr_avg": item["hr_weighted_sum"] / item["hr_weight"]
                if item["hr_weight"] > 0
                else None,
                "cadence_avg": item["cadence_weighted_sum"] / item["cadence_weight"]
                if item["cadence_weight"] > 0
                else None,
                "hr_max": item["hr_max"],
                "hr_end": item["hr_end"],
            }
        )
    return normalized


def _build_split_cadence_lookup(sorted_splits: list, velocity_stream: dict) -> dict[int, float]:
    distances = velocity_stream.get("distance") or []
    cadences = velocity_stream.get("cadence") or []

    if not sorted_splits or len(distances) < 2 or len(cadences) < 2:
        return {}

    split_ranges = []
    start_distance = 0.0
    for split in sorted_splits:
        if split.split_index is None or split.distance is None or split.distance <= 0:
            continue
        end_distance = start_distance + float(split.distance)
        split_ranges.append(
            {
                "split_index": split.split_index,
                "start_distance": start_distance,
                "end_distance": end_distance,
                "cadence_weighted_sum": 0.0,
                "cadence_weight": 0.0,
            }
        )
        start_distance = end_distance

    if not split_ranges:
        return {}

    stream_length = min(len(distances), len(cadences))
    range_index = 0
    for index in range(1, stream_length):
        current_distance = distances[index]
        previous_distance = distances[index - 1]
        current_cadence = cadences[index]

        if current_distance is None or previous_distance is None or current_cadence is None:
            continue

        distance_delta = current_distance - previous_distance
        if distance_delta <= 0:
            continue

        midpoint_distance = previous_distance + (distance_delta / 2)
        while (
            range_index < len(split_ranges) - 1
            and midpoint_distance > split_ranges[range_index]["end_distance"]
        ):
            range_index += 1

        current_range = split_ranges[range_index]
        if midpoint_distance < current_range["start_distance"] or midpoint_distance > current_range["end_distance"]:
            continue

        current_range["cadence_weighted_sum"] += current_cadence * distance_delta
        current_range["cadence_weight"] += distance_delta

    cadence_lookup = {}
    for item in split_ranges:
        if item["cadence_weight"] <= 0:
            continue
        cadence_lookup[item["split_index"]] = item["cadence_weighted_sum"] / item["cadence_weight"]

    return cadence_lookup


def _name_suggests_interval(activity: Activity) -> bool:
    name = (activity.name or "").lower()
    return any(keyword in name for keyword in INTERVAL_KEYWORDS)


def _calculate_pace_sec_per_km(distance_m: float | None, moving_time_s: int | None) -> float | None:
    if not distance_m or not moving_time_s or distance_m <= 0:
        return None
    return moving_time_s / (distance_m / 1000)


def _estimate_sample_sec(activity: Activity, time_values: list[float], speed_values: list[float]) -> float:
    if len(time_values) >= 2:
        deltas = [current - previous for previous, current in zip(time_values, time_values[1:]) if current > previous]
        if deltas:
            return sum(deltas) / len(deltas)
    if activity.moving_time and speed_values:
        return float(activity.moving_time) / len(speed_values)
    return 1.0


def _avg(values: list[float]) -> float | None:
    filtered = [value for value in values if value is not None]
    if not filtered:
        return None
    return sum(filtered) / len(filtered)


def _quantile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    position = (len(ordered) - 1) * q
    lower = int(position)
    upper = min(lower + 1, len(ordered) - 1)
    fraction = position - lower
    return ordered[lower] + (ordered[upper] - ordered[lower]) * fraction


def _calculate_activity_velocity_cv(velocity_stream: dict) -> float | None:
    velocity_values = [
        float(value)
        for value in (velocity_stream.get("velocity_smooth") or [])
        if value is not None and value > 0
    ]
    mean_velocity = _avg(velocity_values)
    if len(velocity_values) < 2 or mean_velocity is None or mean_velocity <= 0:
        return None

    variance = sum((value - mean_velocity) ** 2 for value in velocity_values) / len(velocity_values)
    std_dev = variance ** 0.5
    return round(std_dev / mean_velocity, 6)


def _sum_optional(left: float | None, right: float | None) -> float | None:
    if left is None and right is None:
        return None
    return float(left or 0.0) + float(right or 0.0)


def _max_optional(left: float | None, right: float | None) -> float | None:
    if left is None:
        return right
    if right is None:
        return left
    return max(left, right)


def _string_value(value: object) -> str:
    if value is None:
        return UNKNOWN_VALUE
    text = str(value).strip()
    return text or UNKNOWN_VALUE


def _format_distance_km(value_m: float | None) -> str:
    if value_m is None:
        return UNKNOWN_VALUE
    distance_km = value_m / 1000
    if abs(distance_km - round(distance_km)) < 0.05:
        return f"{round(distance_km)} km"
    return f"{round(distance_km, 2)} km"


def _format_distance_phase(value_m: float | None) -> str | None:
    if value_m is None:
        return None
    if value_m >= 1000:
        return _format_distance_km(value_m)
    return f"{int(round(value_m))} meter"


def _format_duration(value_seconds: int | float | None) -> str:
    if value_seconds is None:
        return UNKNOWN_VALUE

    total_seconds = int(round(float(value_seconds)))
    hours = total_seconds // 3600
    minutes = (total_seconds % 3600) // 60
    seconds = total_seconds % 60

    parts = []
    if hours > 0:
        parts.append(f"{hours} jam")
    if minutes > 0:
        parts.append(f"{minutes} menit")
    if seconds > 0 or not parts:
        parts.append(f"{seconds} detik")
    return " ".join(parts)


def _format_datetime(value: datetime | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    if value.tzinfo is not None:
        return value.isoformat()
    return value.strftime("%Y-%m-%d %H:%M:%S")


def _format_pace(value_sec_per_km: float | None) -> str:
    if value_sec_per_km is None:
        return UNKNOWN_VALUE
    return _format_pace_value(value_sec_per_km)


def _format_speed_as_pace(avg_speed_mps: float | None) -> str | None:
    if avg_speed_mps is None or avg_speed_mps <= 0:
        return None
    return _format_pace_value(1000 / avg_speed_mps)


def _format_pace_value(value_sec_per_km: float) -> str:
    total_seconds = int(round(value_sec_per_km))
    minutes = total_seconds // 60
    seconds = total_seconds % 60
    return f"{minutes} menit {seconds:02d} detik/km"


def _format_heartrate(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    return f"{round(value)} bpm"


def _format_cadence(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    return f"{round(value) * 2} spm"


def _format_optional_cadence(value: float | None) -> str | None:
    if value is None:
        return None
    return _format_cadence(value)


def _format_stream_cadence(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    return f"{round(value)} spm"


def _format_percentage(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    return f"{round(value, 1)}%"


def _format_signed_percentage(
    value: float | None,
    *,
    decimals: int = 1,
    with_plus: bool = True,
) -> str:
    if value is None:
        return UNKNOWN_VALUE
    rounded = round(value, decimals)
    if rounded > 0 and with_plus:
        return f"+{rounded}%"
    return f"{rounded}%"


def _format_signed_bpm(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    rounded = round(value, 1)
    if rounded > 0:
        return f"+{rounded} bpm"
    return f"{rounded} bpm"


def _format_signed_seconds_per_km(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    rounded = round(value, 1)
    if rounded > 0:
        return f"+{rounded} detik/km"
    return f"{rounded} detik/km"


def _speed_to_pace_sec_per_km(speed_mps: float | None) -> float | None:
    if speed_mps is None or speed_mps <= 0:
        return None
    return 1000 / speed_mps


def _stream_cadence_to_spm(value: float | None) -> float | None:
    if value is None:
        return None
    return float(value) * 2


def _format_elevation(value: float | None) -> str:
    if value is None:
        return UNKNOWN_VALUE
    return f"{round(value)} m"


def _format_elevation_difference(value: float | None) -> str | None:
    if value is None:
        return None
    rounded = round(value, 1)
    if rounded > 0:
        return f"+{rounded} m"
    return f"{rounded} m"
