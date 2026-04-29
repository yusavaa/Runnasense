from __future__ import annotations

from dataclasses import dataclass
from math import ceil
from statistics import fmean
from typing import Any, Mapping, Sequence


StreamPoint = Mapping[str, Any]


@dataclass(slots=True)
class DetectorConfig:
    # Windowing and data quality.
    window_size_sec: int = 60
    min_points_per_window: int = 4
    min_distance_change_m: float = 20.0
    min_distance_for_grade_m: float = 40.0
    min_window_coverage_sec: float = 30.0
    smoothing_span_windows: int = 3

    # Baseline and timing.
    warm_up_exclusion_minutes: int = 6
    baseline_window_count: int = 3
    baseline_minute_floor: int = 2
    baseline_after_warmup_minutes: int = 1
    baseline_search_window_limit: int = 6
    baseline_max_grade_pct: float = 1.0
    baseline_max_hr_variation_bpm: float = 6.0
    baseline_max_pace_variation_sec: float = 15.0
    late_phase_minute_floor: int = 15
    late_phase_fraction: float = 0.65

    # Grouping.
    min_occurrence_windows: int = 2
    merge_gap_windows: int = 1
    cardiac_drift_min_occurrence_windows: int = 3
    terrain_min_occurrence_windows: int = 2
    fatigue_min_occurrence_windows: int = 2

    # Tail fragment handling.
    tail_min_coverage_sec: float = 35.0
    tail_min_point_ratio: float = 0.6

    # Terrain explanation thresholds.
    terrain_min_hr_rise_bpm: float = 5.0
    terrain_min_grade_pct: float = 1.5
    terrain_min_elevation_gain_m: float = 2.0
    terrain_max_pace_slowing_sec: float = 25.0
    terrain_max_pace_improvement_sec: float = 10.0

    # Cardiac drift thresholds.
    cardiac_drift_min_hr_rise_bpm: float = 8.0
    cardiac_drift_max_grade_pct: float = 0.8
    cardiac_drift_max_elevation_gain_m: float = 1.5
    cardiac_drift_max_pace_improvement_sec: float = 5.0
    cardiac_drift_max_pace_slowing_sec: float = 12.0
    cardiac_drift_min_efficiency_drop_pct: float = 4.0

    # Late fatigue / efficiency drop thresholds.
    fatigue_min_pace_slowing_sec: float = 18.0
    fatigue_max_grade_pct: float = 1.0
    fatigue_max_elevation_gain_m: float = 2.0
    fatigue_max_hr_rise_bpm: float = 6.0
    fatigue_min_efficiency_drop_pct: float = 7.0
    fatigue_min_effort_cost_increase_pct: float = 7.0
    fatigue_max_cadence_rise_spm: float = 1.0


@dataclass(slots=True)
class MinuteWindow:
    index: int
    start_sec: int
    end_sec: int
    start_minute: int
    end_minute: int
    point_count: int
    coverage_sec: float | None
    avg_heart_rate: float | None
    avg_pace_sec_per_km: float | None
    avg_cadence_spm: float | None
    elevation_start: float | None
    elevation_end: float | None
    elevation_change_m: float | None
    distance_change_m: float | None
    avg_grade_pct: float | None
    smoothed_heart_rate: float | None = None
    smoothed_pace_sec_per_km: float | None = None
    smoothed_cadence_spm: float | None = None
    smoothed_grade_pct: float | None = None
    speed_mps: float | None = None
    effort_cost: float | None = None
    efficiency_factor: float | None = None
    delta_hr_bpm: float | None = None
    delta_pace_sec_per_km: float | None = None
    delta_cadence_spm: float | None = None
    delta_grade_pct: float | None = None
    hr_change_vs_baseline: float | None = None
    pace_change_vs_baseline_sec: float | None = None
    cadence_change_vs_baseline_spm: float | None = None
    grade_change_vs_baseline_pct: float | None = None
    efficiency_change_pct: float | None = None
    effort_cost_change_pct: float | None = None
    decoupling_like_pct: float | None = None
    valid_for_detection: bool = False


@dataclass(slots=True)
class BaselineStats:
    avg_heart_rate: float | None
    avg_pace_sec_per_km: float | None
    avg_cadence_spm: float | None
    avg_grade_pct: float | None
    efficiency_factor: float | None
    effort_cost: float | None


def detect_run_phenomena(
    stream_points: Sequence[StreamPoint],
    config: DetectorConfig | None = None,
) -> dict[str, Any]:
    active_config = config or DetectorConfig()
    windows = aggregate_minute_windows(stream_points, active_config)
    if not windows:
        return {"detectors": _empty_detector_payload()}

    smooth_windows(windows, active_config)
    baseline = build_baseline_stats(windows, active_config)
    enrich_window_features(windows, baseline, active_config)
    apply_tail_fragment_exclusion(windows, active_config)

    terrain_priority_windows = _match_terrain_driven_hr_rise_windows(windows, active_config)
    terrain_occurrences = merge_occurrences(
        terrain_priority_windows,
        detector_type="terrain_driven_hr_rise",
        config=active_config,
        min_occurrence_windows=active_config.terrain_min_occurrence_windows,
    )
    terrain_priority_indexes = {window.index for window in terrain_priority_windows}

    drift_occurrences = detect_cardiac_drift(
        windows,
        active_config,
        excluded_window_indexes=terrain_priority_indexes,
    )
    fatigue_occurrences = detect_late_fatigue_efficiency_drop(windows, active_config)

    return {
        "detectors": [
            {
                "type": "cardiac_drift",
                "occurrence_count": len(drift_occurrences),
                "occurrences": drift_occurrences,
            },
            {
                "type": "terrain_driven_hr_rise",
                "occurrence_count": len(terrain_occurrences),
                "occurrences": terrain_occurrences,
            },
            {
                "type": "late_fatigue_efficiency_drop",
                "occurrence_count": len(fatigue_occurrences),
                "occurrences": fatigue_occurrences,
            },
        ]
    }


def aggregate_minute_windows(
    stream_points: Sequence[StreamPoint],
    config: DetectorConfig,
) -> list[MinuteWindow]:
    normalized_points = sorted(
        (point for point in stream_points if _as_float(point.get("timestamp_sec")) is not None),
        key=lambda item: float(item["timestamp_sec"]),
    )
    if not normalized_points:
        return []

    origin_sec = int(float(normalized_points[0]["timestamp_sec"]))
    buckets: dict[int, list[StreamPoint]] = {}
    for point in normalized_points:
        timestamp_sec = int(float(point["timestamp_sec"]))
        window_index = max(0, (timestamp_sec - origin_sec) // config.window_size_sec)
        buckets.setdefault(window_index, []).append(point)

    windows: list[MinuteWindow] = []
    for window_index in sorted(buckets):
        aggregated = _aggregate_single_window(
            window_index=window_index,
            points=buckets[window_index],
            config=config,
        )
        if aggregated is not None:
            windows.append(aggregated)

    return windows


def smooth_windows(windows: list[MinuteWindow], config: DetectorConfig) -> None:
    if not windows:
        return

    radius = max(0, config.smoothing_span_windows // 2)
    for index, window in enumerate(windows):
        neighbor_slice = windows[max(0, index - radius) : index + radius + 1]
        window.smoothed_heart_rate = _mean([item.avg_heart_rate for item in neighbor_slice])
        window.smoothed_pace_sec_per_km = _mean([item.avg_pace_sec_per_km for item in neighbor_slice])
        window.smoothed_cadence_spm = _mean([item.avg_cadence_spm for item in neighbor_slice])
        window.smoothed_grade_pct = _mean([item.avg_grade_pct for item in neighbor_slice])


def build_baseline_stats(
    windows: Sequence[MinuteWindow],
    config: DetectorConfig,
) -> BaselineStats | None:
    baseline_start_minute = max(
        config.baseline_minute_floor,
        config.warm_up_exclusion_minutes + config.baseline_after_warmup_minutes,
    )
    post_warmup_candidates = [
        window
        for window in windows
        if _window_has_required_data(window, config)
        and window.start_minute >= baseline_start_minute
    ]
    early_post_warmup_pool = post_warmup_candidates[: config.baseline_search_window_limit]
    steady_post_warmup_pool = _select_steady_baseline_windows(early_post_warmup_pool, config)

    if len(steady_post_warmup_pool) >= config.baseline_window_count:
        chosen_windows = steady_post_warmup_pool[: config.baseline_window_count]
    elif len(early_post_warmup_pool) >= config.baseline_window_count:
        chosen_windows = early_post_warmup_pool[: config.baseline_window_count]
    elif len(post_warmup_candidates) >= config.baseline_window_count:
        chosen_windows = post_warmup_candidates[: config.baseline_window_count]
    else:
        chosen_windows = [
            window for window in windows if _window_has_required_data(window, config)
        ][: config.baseline_window_count]

    if not chosen_windows:
        return None

    return BaselineStats(
        avg_heart_rate=_mean([window.smoothed_heart_rate for window in chosen_windows]),
        avg_pace_sec_per_km=_mean([window.smoothed_pace_sec_per_km for window in chosen_windows]),
        avg_cadence_spm=_mean([window.smoothed_cadence_spm for window in chosen_windows]),
        avg_grade_pct=_mean([window.smoothed_grade_pct for window in chosen_windows]),
        efficiency_factor=_mean([_pace_to_efficiency(window.smoothed_pace_sec_per_km, window.smoothed_heart_rate) for window in chosen_windows]),
        effort_cost=_mean([_pace_to_effort_cost(window.smoothed_pace_sec_per_km, window.smoothed_heart_rate) for window in chosen_windows]),
    )


def enrich_window_features(
    windows: list[MinuteWindow],
    baseline: BaselineStats | None,
    config: DetectorConfig,
) -> None:
    previous_window: MinuteWindow | None = None
    for window in windows:
        window.speed_mps = _pace_to_speed(window.smoothed_pace_sec_per_km)
        if window.speed_mps is None and window.distance_change_m is not None:
            window.speed_mps = window.distance_change_m / config.window_size_sec

        if window.smoothed_heart_rate is not None and window.speed_mps is not None and window.speed_mps > 0:
            window.efficiency_factor = window.speed_mps / window.smoothed_heart_rate
            window.effort_cost = window.smoothed_heart_rate / window.speed_mps

        if previous_window is not None:
            window.delta_hr_bpm = _delta(window.smoothed_heart_rate, previous_window.smoothed_heart_rate)
            window.delta_pace_sec_per_km = _delta(
                window.smoothed_pace_sec_per_km,
                previous_window.smoothed_pace_sec_per_km,
            )
            window.delta_cadence_spm = _delta(window.smoothed_cadence_spm, previous_window.smoothed_cadence_spm)
            window.delta_grade_pct = _delta(window.smoothed_grade_pct, previous_window.smoothed_grade_pct)

        if baseline is not None:
            window.hr_change_vs_baseline = _delta(window.smoothed_heart_rate, baseline.avg_heart_rate)
            window.pace_change_vs_baseline_sec = _delta(
                window.smoothed_pace_sec_per_km,
                baseline.avg_pace_sec_per_km,
            )
            window.cadence_change_vs_baseline_spm = _delta(
                window.smoothed_cadence_spm,
                baseline.avg_cadence_spm,
            )
            window.grade_change_vs_baseline_pct = _delta(window.smoothed_grade_pct, baseline.avg_grade_pct)
            window.efficiency_change_pct = _pct_change(window.efficiency_factor, baseline.efficiency_factor)
            window.effort_cost_change_pct = _pct_change(window.effort_cost, baseline.effort_cost)
            if window.efficiency_change_pct is not None:
                window.decoupling_like_pct = -window.efficiency_change_pct

        window.valid_for_detection = _window_has_required_data(window, config)
        previous_window = window


def detect_cardiac_drift(
    windows: Sequence[MinuteWindow],
    config: DetectorConfig,
    excluded_window_indexes: set[int] | None = None,
) -> list[dict[str, Any]]:
    excluded_indexes = excluded_window_indexes or set()
    matched_windows: list[MinuteWindow] = []
    for window in windows:
        if not window.valid_for_detection:
            continue
        if window.index in excluded_indexes:
            continue
        if window.start_minute <= config.warm_up_exclusion_minutes:
            continue
        if window.hr_change_vs_baseline is None or window.hr_change_vs_baseline < config.cardiac_drift_min_hr_rise_bpm:
            continue
        if window.pace_change_vs_baseline_sec is None:
            continue
        if window.pace_change_vs_baseline_sec < -config.cardiac_drift_max_pace_improvement_sec:
            continue
        if window.pace_change_vs_baseline_sec > config.cardiac_drift_max_pace_slowing_sec:
            continue
        if _has_terrain_explanation(
            window,
            grade_limit=config.cardiac_drift_max_grade_pct,
            elevation_limit=config.cardiac_drift_max_elevation_gain_m,
        ):
            continue
        if (
            window.efficiency_change_pct is not None
            and window.efficiency_change_pct > -config.cardiac_drift_min_efficiency_drop_pct
        ):
            continue
        matched_windows.append(window)

    return merge_occurrences(
        matched_windows,
        detector_type="cardiac_drift",
        config=config,
        min_occurrence_windows=config.cardiac_drift_min_occurrence_windows,
    )


def detect_terrain_driven_hr_rise(
    windows: Sequence[MinuteWindow],
    config: DetectorConfig,
) -> list[dict[str, Any]]:
    return merge_occurrences(
        _match_terrain_driven_hr_rise_windows(windows, config),
        detector_type="terrain_driven_hr_rise",
        config=config,
        min_occurrence_windows=config.terrain_min_occurrence_windows,
    )


def detect_late_fatigue_efficiency_drop(
    windows: Sequence[MinuteWindow],
    config: DetectorConfig,
) -> list[dict[str, Any]]:
    if not windows:
        return []

    session_end_minute = windows[-1].end_minute
    late_start_minute = max(
        config.late_phase_minute_floor,
        ceil(session_end_minute * config.late_phase_fraction),
    )

    matched_windows: list[MinuteWindow] = []
    for window in windows:
        if not window.valid_for_detection:
            continue
        if window.start_minute < late_start_minute:
            continue
        if window.pace_change_vs_baseline_sec is None or window.pace_change_vs_baseline_sec < config.fatigue_min_pace_slowing_sec:
            continue
        if _has_terrain_explanation(
            window,
            grade_limit=config.fatigue_max_grade_pct,
            elevation_limit=config.fatigue_max_elevation_gain_m,
        ):
            continue

        hr_flat_or_rising_weakly = (
            window.hr_change_vs_baseline is not None
            and window.hr_change_vs_baseline <= config.fatigue_max_hr_rise_bpm
        )
        efficiency_drop = (
            window.efficiency_change_pct is not None
            and window.efficiency_change_pct <= -config.fatigue_min_efficiency_drop_pct
        )
        effort_cost_rise = (
            window.effort_cost_change_pct is not None
            and window.effort_cost_change_pct >= config.fatigue_min_effort_cost_increase_pct
        )
        cadence_not_rising = (
            window.cadence_change_vs_baseline_spm is None
            or window.cadence_change_vs_baseline_spm <= config.fatigue_max_cadence_rise_spm
        )

        if not cadence_not_rising:
            continue
        if not (hr_flat_or_rising_weakly or efficiency_drop or effort_cost_rise):
            continue

        matched_windows.append(window)

    return merge_occurrences(
        matched_windows,
        detector_type="late_fatigue_efficiency_drop",
        config=config,
        min_occurrence_windows=config.fatigue_min_occurrence_windows,
    )


def merge_occurrences(
    matched_windows: Sequence[MinuteWindow],
    detector_type: str,
    config: DetectorConfig,
    min_occurrence_windows: int | None = None,
) -> list[dict[str, Any]]:
    if not matched_windows:
        return []

    sorted_windows = sorted(matched_windows, key=lambda item: item.start_minute)
    groups: list[list[MinuteWindow]] = []
    current_group: list[MinuteWindow] = [sorted_windows[0]]

    for window in sorted_windows[1:]:
        previous_window = current_group[-1]
        max_allowed_gap = config.merge_gap_windows + 1
        if window.start_minute <= previous_window.end_minute + max_allowed_gap:
            current_group.append(window)
            continue

        groups.append(current_group)
        current_group = [window]

    groups.append(current_group)

    occurrences: list[dict[str, Any]] = []
    required_windows = min_occurrence_windows or config.min_occurrence_windows
    for group in groups:
        if len(group) < required_windows:
            continue
        occurrences.append(_build_occurrence_payload(group, detector_type))

    return occurrences


def _aggregate_single_window(
    *,
    window_index: int,
    points: Sequence[StreamPoint],
    config: DetectorConfig,
) -> MinuteWindow | None:
    if len(points) < config.min_points_per_window:
        return None

    timestamps = [_as_float(point.get("timestamp_sec")) for point in points]
    heart_rates = [_as_float(point.get("heart_rate")) for point in points]
    paces = [_as_float(point.get("pace_sec_per_km")) for point in points]
    cadences = [_as_float(point.get("cadence_spm")) for point in points]
    elevations = [_as_float(point.get("elevation_m")) for point in points]
    distances = [_as_float(point.get("distance_m")) for point in points]

    elevation_start = _first_valid(elevations)
    elevation_end = _last_valid(elevations)
    elevation_change_m = _delta(elevation_end, elevation_start)

    distance_start = _first_valid(distances)
    distance_end = _last_valid(distances)
    distance_change_m = _delta(distance_end, distance_start)
    if distance_change_m is not None and distance_change_m < 0:
        distance_change_m = None

    avg_grade_pct = None
    if (
        elevation_change_m is not None
        and distance_change_m is not None
        and distance_change_m >= config.min_distance_for_grade_m
    ):
        avg_grade_pct = (elevation_change_m / distance_change_m) * 100.0

    first_timestamp = _first_valid(timestamps)
    last_timestamp = _last_valid(timestamps)
    coverage_sec = _delta(last_timestamp, first_timestamp)

    return MinuteWindow(
        index=window_index,
        start_sec=window_index * config.window_size_sec,
        end_sec=((window_index + 1) * config.window_size_sec) - 1,
        start_minute=window_index + 1,
        end_minute=window_index + 1,
        point_count=len(points),
        coverage_sec=coverage_sec,
        avg_heart_rate=_mean(heart_rates),
        avg_pace_sec_per_km=_mean(paces),
        avg_cadence_spm=_mean(cadences),
        elevation_start=elevation_start,
        elevation_end=elevation_end,
        elevation_change_m=elevation_change_m,
        distance_change_m=distance_change_m,
        avg_grade_pct=avg_grade_pct,
    )


def _window_has_required_data(window: MinuteWindow, config: DetectorConfig) -> bool:
    return bool(
        window.point_count >= config.min_points_per_window
        and window.coverage_sec is not None
        and window.coverage_sec >= config.min_window_coverage_sec
        and window.distance_change_m is not None
        and window.distance_change_m >= config.min_distance_change_m
        and window.avg_heart_rate is not None
        and window.avg_pace_sec_per_km is not None
    )


def apply_tail_fragment_exclusion(
    windows: list[MinuteWindow],
    config: DetectorConfig,
) -> None:
    if len(windows) < 2:
        return

    last_window = windows[-1]
    reference_points = [
        window.point_count
        for window in windows[:-1]
        if _window_has_required_data(window, config)
    ]
    if reference_points:
        expected_point_count = _median(reference_points)
        minimum_tail_points = max(
            config.min_points_per_window,
            ceil(expected_point_count * config.tail_min_point_ratio),
        )
    else:
        minimum_tail_points = config.min_points_per_window

    if (
        last_window.coverage_sec is None
        or last_window.coverage_sec < config.tail_min_coverage_sec
        or last_window.point_count < minimum_tail_points
    ):
        last_window.valid_for_detection = False


def _select_steady_baseline_windows(
    windows: Sequence[MinuteWindow],
    config: DetectorConfig,
) -> list[MinuteWindow]:
    if not windows:
        return []

    mean_hr = _mean([window.smoothed_heart_rate for window in windows])
    mean_pace = _mean([window.smoothed_pace_sec_per_km for window in windows])
    steady_windows = [
        window
        for window in windows
        if _is_baseline_window_stable(
            window,
            mean_hr=mean_hr,
            mean_pace=mean_pace,
            config=config,
        )
    ]
    return steady_windows


def _is_baseline_window_stable(
    window: MinuteWindow,
    *,
    mean_hr: float | None,
    mean_pace: float | None,
    config: DetectorConfig,
) -> bool:
    grade_pct = window.smoothed_grade_pct if window.smoothed_grade_pct is not None else window.avg_grade_pct
    if grade_pct is not None and abs(grade_pct) > config.baseline_max_grade_pct:
        return False
    if mean_hr is not None and window.smoothed_heart_rate is not None:
        if abs(window.smoothed_heart_rate - mean_hr) > config.baseline_max_hr_variation_bpm:
            return False
    if mean_pace is not None and window.smoothed_pace_sec_per_km is not None:
        if abs(window.smoothed_pace_sec_per_km - mean_pace) > config.baseline_max_pace_variation_sec:
            return False
    return True


def _match_terrain_driven_hr_rise_windows(
    windows: Sequence[MinuteWindow],
    config: DetectorConfig,
) -> list[MinuteWindow]:
    matched_windows: list[MinuteWindow] = []
    for window in windows:
        if not window.valid_for_detection:
            continue
        if window.start_minute <= config.warm_up_exclusion_minutes:
            continue
        if window.hr_change_vs_baseline is None or window.hr_change_vs_baseline < config.terrain_min_hr_rise_bpm:
            continue
        if not _has_terrain_explanation(
            window,
            grade_limit=config.terrain_min_grade_pct,
            elevation_limit=config.terrain_min_elevation_gain_m,
        ):
            continue
        if window.pace_change_vs_baseline_sec is not None:
            if window.pace_change_vs_baseline_sec > config.terrain_max_pace_slowing_sec:
                continue
            if window.pace_change_vs_baseline_sec < -config.terrain_max_pace_improvement_sec:
                continue
        matched_windows.append(window)
    return matched_windows


def _build_occurrence_payload(
    windows: Sequence[MinuteWindow],
    detector_type: str,
) -> dict[str, Any]:
    start_minute = windows[0].start_minute
    end_minute = windows[-1].end_minute
    evidence = _compact_dict(
        {
            "avg_hr_bpm": _round_float(_mean([window.smoothed_heart_rate for window in windows])),
            "avg_pace_sec_per_km": _round_float(_mean([window.smoothed_pace_sec_per_km for window in windows])),
            "avg_grade_pct": _round_float(_mean([window.smoothed_grade_pct for window in windows])),
            "avg_cadence_spm": _round_float(_mean([window.smoothed_cadence_spm for window in windows])),
            "hr_change_vs_baseline": _round_float(_mean([window.hr_change_vs_baseline for window in windows])),
            "pace_change_vs_baseline_sec": _round_float(
                _mean([window.pace_change_vs_baseline_sec for window in windows])
            ),
            "efficiency_change_pct": _round_float(_mean([window.efficiency_change_pct for window in windows])),
            "effort_cost_change_pct": _round_float(_mean([window.effort_cost_change_pct for window in windows])),
        }
    )

    return {
        "type": detector_type,
        "start_minute": start_minute,
        "end_minute": end_minute,
        "duration_minutes": end_minute - start_minute + 1,
        "window_count": len(windows),
        "explanation": _build_occurrence_explanation(detector_type),
        "evidence": evidence,
    }


def _build_occurrence_explanation(detector_type: str) -> str:
    if detector_type == "cardiac_drift":
        return "Detak jantung meningkat sementara kecepatan tetap stabil atau sedikit lebih lambat di medan yang relatif datar."
    if detector_type == "terrain_driven_hr_rise":
        return "Detak jantung meningkat selama tanjakan."
    if detector_type == "late_fatigue_efficiency_drop":
        return "Kecepatan melambat dengan efisiensi yang memburuk dan tanpa adanya tanjakan."
    return "Meaningful change detected in the minute windows."


def _has_terrain_explanation(
    window: MinuteWindow,
    *,
    grade_limit: float,
    elevation_limit: float,
) -> bool:
    grade_pct = window.smoothed_grade_pct if window.smoothed_grade_pct is not None else window.avg_grade_pct
    elevation_gain = window.elevation_change_m

    has_grade_signal = grade_pct is not None and grade_pct >= grade_limit
    has_elevation_signal = elevation_gain is not None and elevation_gain >= elevation_limit
    return has_grade_signal or has_elevation_signal


def _pace_to_speed(pace_sec_per_km: float | None) -> float | None:
    if pace_sec_per_km is None or pace_sec_per_km <= 0:
        return None
    return 1000.0 / pace_sec_per_km


def _pace_to_effort_cost(pace_sec_per_km: float | None, heart_rate: float | None) -> float | None:
    speed_mps = _pace_to_speed(pace_sec_per_km)
    if speed_mps is None or heart_rate is None or heart_rate <= 0:
        return None
    return heart_rate / speed_mps


def _pace_to_efficiency(pace_sec_per_km: float | None, heart_rate: float | None) -> float | None:
    speed_mps = _pace_to_speed(pace_sec_per_km)
    if speed_mps is None or heart_rate is None or heart_rate <= 0:
        return None
    return speed_mps / heart_rate


def _mean(values: Sequence[float | None]) -> float | None:
    numeric_values = [value for value in values if value is not None]
    if not numeric_values:
        return None
    if len(numeric_values) >= 5:
        ordered = sorted(numeric_values)
        trim = max(1, int(len(ordered) * 0.1))
        trimmed = ordered[trim:-trim] or ordered
        return fmean(trimmed)
    return fmean(numeric_values)


def _median(values: Sequence[float]) -> float:
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2 == 1:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2


def _delta(current: float | None, previous: float | None) -> float | None:
    if current is None or previous is None:
        return None
    return current - previous


def _pct_change(current: float | None, baseline: float | None) -> float | None:
    if current is None or baseline is None or baseline == 0:
        return None
    return ((current - baseline) / baseline) * 100.0


def _first_valid(values: Sequence[float | None]) -> float | None:
    for value in values:
        if value is not None:
            return value
    return None


def _last_valid(values: Sequence[float | None]) -> float | None:
    for value in reversed(values):
        if value is not None:
            return value
    return None


def _as_float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _round_float(value: float | None) -> float | None:
    if value is None:
        return None
    return round(value, 1)


def _compact_dict(payload: Mapping[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in payload.items() if value is not None}


def _empty_detector_payload() -> list[dict[str, Any]]:
    return [
        {
            "type": "cardiac_drift",
            "occurrence_count": 0,
            "occurrences": [],
        },
        {
            "type": "terrain_driven_hr_rise",
            "occurrence_count": 0,
            "occurrences": [],
        },
        {
            "type": "late_fatigue_efficiency_drop",
            "occurrence_count": 0,
            "occurrences": [],
        },
    ]


__all__ = [
    "BaselineStats",
    "DetectorConfig",
    "MinuteWindow",
    "aggregate_minute_windows",
    "build_baseline_stats",
    "detect_cardiac_drift",
    "detect_late_fatigue_efficiency_drop",
    "detect_run_phenomena",
    "detect_terrain_driven_hr_rise",
    "enrich_window_features",
    "merge_occurrences",
    "smooth_windows",
]
