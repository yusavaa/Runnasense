from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from itertools import combinations

from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload, selectinload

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
from app.models.evaluation import WeeklyEvaluation
from app.models.training_plan import TrainingPlan
from app.models.training_session import TrainingSession
from app.models.training_session_block import TrainingSessionBlock
from app.models.training_week import TrainingWeek
from app.models.user import User
from app.prompts import (
    generate_training_plan_prompt,
    generate_training_week_sessions_prompt,
    generate_weekly_performance_review_prompt,
)
from app.schemas.training_plan import (
    TrainingPlanGenerateRequest,
    TrainingSessionAttachActivityRequest,
    TrainingSessionUpdateRequest,
)
from app.services import activity_service, llm_service
from app.services.training_plan_utils import calculate_actual_load, calculate_default_planned_load

DEFAULT_ANALYSIS_WINDOW_DAYS = 28
KEY_SESSION_TYPES = {
    SessionType.INTERVAL.value,
    SessionType.LONG_RUN.value,
    SessionType.TEMPO_RUN.value,
    SessionType.PROGRESSION_RUN.value,
    SessionType.HILL_REPEATS.value,
}
VALID_SESSION_STATUSES = {status.value for status in SessionStatus}
DAY_ORDER = {
    "monday": 1,
    "tuesday": 2,
    "wednesday": 3,
    "thursday": 4,
    "friday": 5,
    "saturday": 6,
    "sunday": 7,
}
DAY_NAMES = tuple(DAY_ORDER.keys())
PRIORITY_ORDER = {
    SessionPriority.HIGH.value: 0,
    SessionPriority.MEDIUM.value: 1,
    SessionPriority.LOW.value: 2,
}
SESSION_TYPE_SCHEDULE_ORDER = {
    SessionType.INTERVAL.value: 0,
    SessionType.TEMPO_RUN.value: 1,
    SessionType.HILL_REPEATS.value: 1,
    SessionType.FARTLEK.value: 1,
    SessionType.PROGRESSION_RUN.value: 2,
    SessionType.EASY_RUN.value: 3,
    SessionType.RECOVERY_RUN.value: 4,
    SessionType.LONG_RUN.value: 5,
    SessionType.REST.value: 6,
}
SESSION_TYPE_KEEP_ORDER = {
    SessionType.LONG_RUN.value: 0,
    SessionType.INTERVAL.value: 1,
    SessionType.TEMPO_RUN.value: 1,
    SessionType.HILL_REPEATS.value: 1,
    SessionType.FARTLEK.value: 1,
    SessionType.PROGRESSION_RUN.value: 2,
    SessionType.EASY_RUN.value: 3,
    SessionType.RECOVERY_RUN.value: 4,
    SessionType.REST.value: 5,
}
PACE_PATTERN = re.compile(r"(?P<minutes>\d{1,2}):(?P<seconds>\d{2})")
INJURY_NOTE_PATTERNS = (
    "cedera",
    "cidera",
    "injury",
    "injured",
    "nyeri",
    "sakit",
    "pain",
    "hamstring",
    "lutut",
    "knee",
    "ankle",
    "engkel",
    "pergelangan",
    "betis",
    "calf",
    "achilles",
    "shin",
    "plantar",
)
FATIGUE_NOTE_PATTERNS = (
    "lelah",
    "kelelahan",
    "capek",
    "fatigue",
    "fatigued",
    "berat",
    "heavy legs",
    "pegal",
    "sore",
    "ngos",
)
ILLNESS_NOTE_PATTERNS = (
    "flu",
    "demam",
    "fever",
    "pusing",
    "dizzy",
    "mual",
    "nausea",
    "batuk",
    "pilek",
    "sick",
    "illness",
    "sakit tenggorokan",
)


def generate_training_plan(db: Session, payload: TrainingPlanGenerateRequest, user) -> dict:
    profile = user.profile
    if profile is None:
        raise ValueError("User profile is required before generating a training plan")

    activity_summary = activity_service.build_activity_summary(
        db,
        user_id=user.id,
        period_days=payload.analysis_window_days,
    )
    llm_input = _build_training_plan_input(
        payload=payload,
        profile=profile,
        activity_summary=activity_summary,
    )

    macro_result = llm_service.analyze_json_prompt(
        prompt=generate_training_plan_prompt(),
        context=llm_input,
    )
    weeks_payload = _normalize_weeks_payload(
        parsed=macro_result["parsed"],
        duration_weeks=payload.duration_weeks,
        profile=profile,
        activity_summary=activity_summary,
    )

    _complete_existing_active_plans(db, user_id=user.id)
    plan = _persist_training_plan_templates(
        db=db,
        user_id=user.id,
        goal=payload.goal,
        goal_date=payload.goal_date,
        duration_weeks=payload.duration_weeks,
        weeks_payload=weeks_payload,
    )

    _generate_week_sessions_internal(
        db=db,
        plan=plan,
        week_number=1,
        force_regenerate=False,
        user=user,
        activity_summary=activity_summary,
    )

    db.commit()
    return {
        "model": macro_result["model"],
        "plan": get_training_plan_by_id(db, plan.id),
    }


def get_active_training_plan(db: Session, user_id: int) -> TrainingPlan | None:
    stmt = (
        _base_training_plan_query()
        .where(
            TrainingPlan.user_id == user_id,
            TrainingPlan.status == TrainingPlanStatus.ACTIVE.value,
        )
        .order_by(TrainingPlan.id.desc())
        .limit(1)
    )
    return _sort_training_plan(db.scalar(stmt))


def get_training_plan_by_id(db: Session, plan_id: int) -> TrainingPlan | None:
    stmt = _base_training_plan_query().where(TrainingPlan.id == plan_id)
    return _sort_training_plan(db.scalar(stmt))


def generate_week_sessions(
    db: Session,
    *,
    plan_id: int,
    week_number: int,
    force_regenerate: bool = False,
) -> dict:
    plan = _get_training_plan_for_generation(db, plan_id)
    if plan is None:
        raise ValueError("Training plan not found")
    if (plan.status or "").lower() != TrainingPlanStatus.ACTIVE.value:
        raise ValueError("Weekly sessions can only be generated for an active training plan")
    if plan.user is None or plan.user.profile is None:
        raise ValueError("User profile is required before generating weekly sessions")

    result = _generate_week_sessions_internal(
        db=db,
        plan=plan,
        week_number=week_number,
        force_regenerate=force_regenerate,
        user=plan.user,
        activity_summary=None,
    )
    db.commit()

    refreshed_plan = get_training_plan_by_id(db, plan.id)
    week = _find_week(refreshed_plan, week_number) if refreshed_plan is not None else None
    if week is None:
        raise ValueError("Training week not found after generating sessions")

    return {
        "model": result["model"],
        "week": week,
    }


def generate_weekly_review(
    db: Session,
    *,
    week_id: int,
    force_regenerate: bool = False,
) -> dict:
    week = _get_training_week_for_review(db, week_id)
    if week is None:
        raise ValueError("Training week not found")
    if week.plan is None or week.plan.user is None or week.plan.user.profile is None:
        raise ValueError("Training week is missing plan, user, or profile context")

    existing_evaluation = week.evaluation
    if existing_evaluation is not None and not force_regenerate and not existing_evaluation.is_stale:
        return {
            "model": existing_evaluation.model or "stored_weekly_review",
            "evaluation": existing_evaluation,
        }

    _validate_weekly_review_ready(week)
    metrics = _build_weekly_review_metrics(week)
    context = _build_weekly_review_input(
        plan=week.plan,
        week=week,
        profile=week.plan.user.profile,
        metrics=metrics,
    )
    llm_result = llm_service.analyze_json_prompt(
        prompt=generate_weekly_performance_review_prompt(),
        context=context,
    )
    review_output = _normalize_weekly_review_output(llm_result["parsed"], metrics)

    evaluation = existing_evaluation or WeeklyEvaluation(
        user_id=week.plan.user_id,
        week_id=week.id,
    )
    if existing_evaluation is None:
        db.add(evaluation)

    _apply_weekly_review_to_evaluation(
        evaluation=evaluation,
        metrics=metrics,
        review_output=review_output,
        model=llm_result["model"],
        raw_output=llm_result["raw_output"],
    )

    db.commit()
    db.refresh(evaluation)
    return {
        "model": llm_result["model"],
        "evaluation": evaluation,
    }


def update_training_session(db: Session, session_id: int, payload: TrainingSessionUpdateRequest) -> TrainingSession | None:
    stmt = (
        select(TrainingSession)
        .options(
            joinedload(TrainingSession.week),
            joinedload(TrainingSession.linked_activity),
            selectinload(TrainingSession.blocks),
        )
        .where(TrainingSession.id == session_id)
    )
    session = db.scalar(stmt)
    if session is None:
        return None

    if payload.status is not None:
        normalized_status = _normalize_enum_value(payload.status, SessionStatus)
        if normalized_status not in VALID_SESSION_STATUSES:
            raise ValueError("Session status must be one of: planned, completed, skipped, partial")
        session.status = normalized_status

        if "actual_completed" not in payload.model_fields_set:
            if normalized_status == SessionStatus.COMPLETED.value:
                session.actual_completed = True
            elif normalized_status == SessionStatus.SKIPPED.value:
                session.actual_completed = False
            elif normalized_status == SessionStatus.PARTIAL.value:
                session.actual_completed = True
            else:
                session.actual_completed = None

        if normalized_status in {SessionStatus.PLANNED.value, SessionStatus.SKIPPED.value}:
            session.linked_activity = None
            if "actual_distance_km" not in payload.model_fields_set:
                session.actual_distance_km = None
            if "actual_duration_min" not in payload.model_fields_set:
                session.actual_duration_min = None
            if "actual_avg_pace" not in payload.model_fields_set:
                session.actual_avg_pace = None
                session.actual_avg_pace_sec_per_km = None
            if "actual_avg_hr" not in payload.model_fields_set:
                session.actual_avg_hr = None
            if "actual_rpe" not in payload.model_fields_set:
                session.actual_rpe = None
            if "actual_notes" not in payload.model_fields_set:
                session.actual_notes = None

    if payload.use_planned_values_as_actual:
        _inject_actuals_from_planned(session, payload)

    if "actual_completed" in payload.model_fields_set:
        session.actual_completed = payload.actual_completed
    if "actual_distance_km" in payload.model_fields_set:
        session.actual_distance_km = payload.actual_distance_km
    if "actual_duration_min" in payload.model_fields_set:
        session.actual_duration_min = payload.actual_duration_min
    if "actual_avg_pace" in payload.model_fields_set:
        session.actual_avg_pace = _normalize_pace_text(payload.actual_avg_pace)
        session.actual_avg_pace_sec_per_km = _pace_to_seconds_per_km(payload.actual_avg_pace)
    if "actual_avg_hr" in payload.model_fields_set:
        session.actual_avg_hr = payload.actual_avg_hr
    if "actual_rpe" in payload.model_fields_set:
        session.actual_rpe = payload.actual_rpe
    if "actual_notes" in payload.model_fields_set:
        session.actual_notes = _as_string(payload.actual_notes)

    if session.week is not None:
        _refresh_week_actual_distance_km(session.week)
        _mark_week_review_stale(db, session.week.id)

    db.commit()
    db.refresh(session)
    return session


def attach_activity_to_training_session(
    db: Session,
    *,
    session_id: int,
    activity_id: int,
    payload: TrainingSessionAttachActivityRequest | None,
) -> TrainingSession | None:
    stmt = (
        select(TrainingSession)
        .options(
            joinedload(TrainingSession.week).joinedload(TrainingWeek.plan),
            joinedload(TrainingSession.linked_activity),
            selectinload(TrainingSession.blocks),
        )
        .where(TrainingSession.id == session_id)
    )
    session = db.scalar(stmt)
    if session is None:
        return None
    if payload is None:
        payload = TrainingSessionAttachActivityRequest()

    activity = activity_service.get_activity_by_id(db, activity_id)
    if activity is None:
        raise ValueError("Activity not found")
    if session.week is None or session.week.plan is None:
        raise ValueError("Training session is missing plan context")
    if activity.user_id != session.week.plan.user_id:
        raise ValueError("Activity user does not match training session owner")
    if (activity.type or "").lower() != "run":
        raise ValueError("Only run activities can be attached to a training session")

    week_start_date, week_end_date = _resolve_training_week_date_range(session.week.plan, session.week.week_number)
    activity_date = _normalize_activity_date(activity.start_date)
    if activity_date < week_start_date or activity_date > week_end_date:
        raise ValueError("Activity is outside the date range for this training week")

    session.linked_activity = activity
    actual_distance_km = round(float(activity.distance or 0.0) / 1000.0, 2)
    actual_duration_min = round(float(activity.moving_time or 0) / 60.0, 1)
    actual_avg_pace_sec_per_km = _calculate_activity_pace_sec_per_km(activity)

    session.actual_distance_km = actual_distance_km if actual_distance_km > 0 else None
    session.actual_duration_min = actual_duration_min if actual_duration_min > 0 else None
    session.actual_avg_hr = float(activity.average_heartrate) if activity.average_heartrate is not None else None
    session.actual_avg_pace_sec_per_km = actual_avg_pace_sec_per_km
    session.actual_avg_pace = _seconds_per_km_to_pace(actual_avg_pace_sec_per_km)

    if payload.actual_rpe is not None:
        session.actual_rpe = payload.actual_rpe
    elif payload.infer_actual_rpe_from_target:
        inferred_rpe = _infer_demo_actual_rpe(session)
        if inferred_rpe is not None:
            session.actual_rpe = inferred_rpe

    resolved_status = _resolve_attached_activity_status(session, payload.status)
    session.status = resolved_status
    session.actual_completed = resolved_status in {SessionStatus.COMPLETED.value, SessionStatus.PARTIAL.value}
    session.actual_notes = _as_string(payload.actual_notes)

    if session.week is not None:
        _refresh_week_actual_distance_km(session.week)
        _mark_week_review_stale(db, session.week.id)

    db.commit()
    db.refresh(session)
    return session


def list_session_week_activities(
    db: Session,
    *,
    session_id: int,
    limit: int = 12,
) -> dict | None:
    stmt = (
        select(TrainingSession)
        .options(joinedload(TrainingSession.week).joinedload(TrainingWeek.plan))
        .where(TrainingSession.id == session_id)
    )
    session = db.scalar(stmt)
    if session is None:
        return None
    if session.week is None or session.week.plan is None:
        raise ValueError("Training session is missing plan context")

    week_start_date, week_end_date = _resolve_training_week_date_range(session.week.plan, session.week.week_number)
    activities = activity_service.list_activities_by_user_in_date_range(
        db,
        user_id=session.week.plan.user_id,
        start_date=week_start_date,
        end_date=week_end_date,
        limit=limit,
        run_only=True,
    )

    return {
        "session_id": session.id,
        "week_number": session.week.week_number,
        "week_start_date": week_start_date,
        "week_end_date": week_end_date,
        "activities": activities,
    }


def _generate_week_sessions_internal(
    *,
    db: Session,
    plan: TrainingPlan,
    week_number: int,
    force_regenerate: bool,
    user: User,
    activity_summary: dict | None,
) -> dict:
    week = _find_week(plan, week_number)
    if week is None:
        raise ValueError("Training week not found")

    if _week_has_sessions(week) and not force_regenerate:
        return {"model": "existing_week_sessions", "week": week}

    if force_regenerate and any((session.status or SessionStatus.PLANNED.value) != SessionStatus.PLANNED.value for session in week.sessions):
        raise ValueError("Cannot regenerate a week that already contains completed, partial, or skipped sessions")

    recent_activity_summary = activity_summary or activity_service.build_activity_summary(
        db,
        user_id=user.id,
        period_days=DEFAULT_ANALYSIS_WINDOW_DAYS,
    )
    adaptation_context = _build_adaptation_context(plan=plan, week=week)
    _apply_week_adaptation(week, adaptation_context)

    llm_input = _build_week_session_generation_input(
        plan=plan,
        week=week,
        profile=user.profile,
        activity_summary=recent_activity_summary,
        adaptation_context=adaptation_context,
    )
    llm_result = llm_service.analyze_json_prompt(
        prompt=generate_training_week_sessions_prompt(),
        context=llm_input,
    )
    sessions_payload = _extract_sessions_payload(llm_result["parsed"])
    sessions_payload = _align_sessions_with_preferred_days(
        profile=user.profile,
        sessions_payload=sessions_payload,
    )
    _replace_week_sessions(db=db, week=week, sessions_payload=sessions_payload)
    _refresh_week_actual_distance_km(week)

    return {
        "model": llm_result["model"],
        "week": week,
    }


def get_week_session_generation_context(
    db: Session,
    *,
    plan_id: int,
    week_number: int,
) -> dict:
    plan = _get_training_plan_for_generation(db, plan_id)
    if plan is None:
        raise ValueError("Training plan not found")
    if plan.user is None or plan.user.profile is None:
        raise ValueError("User profile is required before building weekly session generation context")

    week = _find_week(plan, week_number)
    if week is None:
        raise ValueError("Training week not found")

    recent_activity_summary = activity_service.build_activity_summary(
        db,
        user_id=plan.user.id,
        period_days=DEFAULT_ANALYSIS_WINDOW_DAYS,
    )
    adaptation_context = _build_adaptation_context(plan=plan, week=week)

    return _build_week_session_generation_input(
        plan=plan,
        week=week,
        profile=plan.user.profile,
        activity_summary=recent_activity_summary,
        adaptation_context=adaptation_context,
    )


def _build_training_plan_input(*, payload: TrainingPlanGenerateRequest, profile, activity_summary: dict) -> dict:
    return {
        "profile": _build_profile_context(profile),
        "activity_summary": activity_summary,
        "goal": payload.goal,
        "goal_date": payload.goal_date.isoformat(),
        "duration_weeks": payload.duration_weeks,
    }


def _build_week_session_generation_input(
    *,
    plan: TrainingPlan,
    week: TrainingWeek,
    profile,
    activity_summary: dict,
    adaptation_context: dict,
) -> dict:
    return {
        "profile": _build_profile_context(profile),
        "activity_summary": activity_summary,
        "plan": {
            "goal": plan.goal,
            "goal_date": plan.goal_date.isoformat() if plan.goal_date else None,
            "duration_weeks": plan.duration_weeks,
            "current_week_number": week.week_number,
            "weeks_remaining": max(plan.duration_weeks - week.week_number, 0),
        },
        "current_week": _build_effective_week_generation_context(
            week=week,
            adaptation_context=adaptation_context,
        ),
        "adaptation_context": adaptation_context,
    }


def _build_profile_context(profile) -> dict:
    return {
        "age": profile.age,
        "weight": profile.weight,
        "height": profile.height,
        "fitness_level": profile.fitness_level,
        "running_days_per_week": profile.running_days_per_week,
        "preferred_training_days": profile.preferred_training_days,
        "best_5k_time": profile.best_5k_time,
        "weekly_target_distance": profile.weekly_target_distance,
        "max_heart_rate": profile.max_heart_rate,
        "resting_heart_rate": profile.resting_heart_rate,
    }


def _build_effective_week_generation_context(*, week: TrainingWeek, adaptation_context: dict) -> dict:
    effective_phase = (
        _normalize_enum_value(adaptation_context.get("effective_phase"), TrainingPhase)
        or week.phase
        or TrainingPhase.BASE.value
    )
    effective_target_distance = _as_float(adaptation_context.get("effective_target_distance_km"))
    if effective_target_distance is None:
        effective_target_distance = float(week.target_distance_km or 0.0)

    return {
        "week_number": week.week_number,
        "phase": effective_phase,
        "target_distance_km": round(effective_target_distance, 1),
        "focus": week.focus,
        "notes": week.notes,
    }


def _validate_weekly_review_ready(week: TrainingWeek) -> None:
    non_rest_sessions = _get_non_rest_sessions(week)
    if not non_rest_sessions:
        raise ValueError("Weekly review requires at least one non-rest session")

    planned_sessions = [
        session
        for session in non_rest_sessions
        if (session.status or SessionStatus.PLANNED.value).lower() == SessionStatus.PLANNED.value
    ]
    if planned_sessions:
        raise ValueError("Weekly review can be generated after all non-rest sessions are completed, partial, or skipped")


def _build_weekly_review_input(*, plan: TrainingPlan, week: TrainingWeek, profile, metrics: dict) -> dict:
    week_start_date = None
    week_end_date = None
    try:
        week_start_date, week_end_date = _resolve_training_week_date_range(plan, week.week_number)
    except ValueError:
        pass

    return {
        "profile": _build_profile_context(profile),
        "plan": {
            "goal": plan.goal,
            "goal_date": plan.goal_date.isoformat() if plan.goal_date else None,
            "duration_weeks": plan.duration_weeks,
            "week_number": week.week_number,
            "weeks_remaining": max((plan.duration_weeks or 0) - (week.week_number or 0), 0),
        },
        "week": {
            "id": week.id,
            "week_number": week.week_number,
            "phase": week.phase,
            "target_distance_km": round(week.target_distance_km or 0.0, 1),
            "actual_distance_km": round(week.actual_distance_km or 0.0, 1) if week.actual_distance_km else None,
            "week_start_date": week_start_date.isoformat() if week_start_date else None,
            "week_end_date": week_end_date.isoformat() if week_end_date else None,
            "focus": week.focus,
            "notes": week.notes,
            "adaptation_action_used_for_this_week": week.adaptation_action,
            "adaptation_reason_used_for_this_week": week.adaptation_reason,
        },
        "weekly_metrics": metrics,
    }


def _build_weekly_review_metrics(week: TrainingWeek) -> dict:
    non_rest_sessions = _get_non_rest_sessions(week)
    completed_sessions = [
        session
        for session in non_rest_sessions
        if (session.status or "").lower() == SessionStatus.COMPLETED.value
    ]
    partial_sessions = [
        session
        for session in non_rest_sessions
        if (session.status or "").lower() == SessionStatus.PARTIAL.value
    ]
    skipped_sessions = [
        session
        for session in non_rest_sessions
        if (session.status or "").lower() == SessionStatus.SKIPPED.value
    ]
    completed_like_sessions = [session for session in non_rest_sessions if _is_session_completed(session)]
    planned_distance = sum(float(session.planned_distance_km or 0.0) for session in non_rest_sessions)
    actual_distance = sum(_get_session_actual_distance_km(session) for session in completed_like_sessions)
    planned_load = sum(float(calculate_default_planned_load(session) or 0.0) for session in non_rest_sessions)
    actual_load = sum(float(calculate_actual_load(session) or 0.0) for session in completed_like_sessions)
    completion_points = sum(_get_session_completion_credit(session) for session in non_rest_sessions)
    skipped_key_sessions = [
        _build_weekly_review_session_summary(session)
        for session in skipped_sessions
        if _is_key_training_session(session)
    ]

    completion_rate = round(completion_points / len(non_rest_sessions), 2) if non_rest_sessions else None
    distance_completion_ratio = round(actual_distance / planned_distance, 2) if planned_distance > 0 else None
    load_completion_ratio = round(actual_load / planned_load, 2) if planned_load > 0 and actual_load > 0 else None
    avg_pace = _calculate_weighted_average_actual_pace(completed_like_sessions)
    avg_rpe = _calculate_average_actual_rpe(completed_like_sessions)
    fatigue_score = _calculate_weekly_fatigue_score(
        avg_rpe=avg_rpe,
        load_completion_ratio=load_completion_ratio,
        partial_count=len(partial_sessions),
        skipped_count=len(skipped_sessions),
        planned_count=len(non_rest_sessions),
    )

    recommended_action = _recommend_weekly_adaptation_action(
        week=week,
        completion_rate=completion_rate,
        distance_completion_ratio=distance_completion_ratio,
        load_completion_ratio=load_completion_ratio,
        skipped_key_session_count=len(skipped_key_sessions),
        partial_session_count=len(partial_sessions),
    )
    trend = _classify_weekly_trend(
        completion_rate=completion_rate,
        distance_completion_ratio=distance_completion_ratio,
        recommended_action=recommended_action,
    )
    risk_level = _classify_weekly_risk(
        recommended_action=recommended_action,
        fatigue_score=fatigue_score,
        skipped_key_session_count=len(skipped_key_sessions),
        load_completion_ratio=load_completion_ratio,
    )

    return {
        "has_sessions": bool(non_rest_sessions),
        "week_number": week.week_number,
        "phase": week.phase,
        "planned_session_count": len(non_rest_sessions),
        "completed_session_count": len(completed_sessions),
        "partial_session_count": len(partial_sessions),
        "skipped_session_count": len(skipped_sessions),
        "completion_rate": completion_rate,
        "planned_distance_km": round(planned_distance, 1),
        "actual_distance_km": round(actual_distance, 1),
        "distance_completion_ratio": distance_completion_ratio,
        "planned_load": round(planned_load, 2),
        "actual_load": round(actual_load, 2),
        "load_completion_ratio": load_completion_ratio,
        "avg_pace_sec_per_km": avg_pace,
        "avg_rpe": avg_rpe,
        "avg_compliance_score": round((completion_rate or 0.0) * 100, 1),
        "fatigue_score": fatigue_score,
        "skipped_key_session_count": len(skipped_key_sessions),
        "skipped_key_sessions": skipped_key_sessions,
        "recommended_action": recommended_action,
        "trend": trend.value,
        "risk_level": risk_level.value,
        "sessions": [_build_weekly_review_session_summary(session) for session in non_rest_sessions],
    }


def _build_weekly_review_session_summary(session: TrainingSession) -> dict:
    planned_load = calculate_default_planned_load(session)
    actual_load = calculate_actual_load(session) if _is_session_completed(session) else None
    linked_activity = session.linked_activity

    return {
        "id": session.id,
        "day": session.day,
        "session_type": session.session_type,
        "priority": session.priority,
        "status": session.status,
        "is_key_session": _is_key_training_session(session),
        "planned_distance_km": round(float(session.planned_distance_km or 0.0), 1)
        if session.planned_distance_km is not None
        else None,
        "actual_distance_km": round(_get_session_actual_distance_km(session), 1)
        if _is_session_completed(session)
        else None,
        "distance_completion_ratio": _round_optional(_get_session_distance_completion_ratio(session), 2),
        "planned_duration_min": round(float(session.planned_duration_min), 1)
        if session.planned_duration_min is not None
        else None,
        "actual_duration_min": round(float(session.actual_duration_min), 1)
        if session.actual_duration_min is not None
        else None,
        "planned_load": round(float(planned_load), 2) if planned_load is not None else None,
        "actual_load": round(float(actual_load), 2) if actual_load is not None else None,
        "target_rpe_range": _format_optional_range(session.target_rpe_min, session.target_rpe_max),
        "actual_rpe": session.actual_rpe,
        "target_hr_range": _format_optional_range(session.target_hr_min, session.target_hr_max),
        "actual_avg_hr": round(float(session.actual_avg_hr), 1) if session.actual_avg_hr is not None else None,
        "actual_avg_pace": session.actual_avg_pace,
        "linked_activity_id": session.linked_activity_id,
        "linked_activity_name": getattr(linked_activity, "name", None) if linked_activity is not None else None,
        "goal": session.goal,
        "actual_notes": session.actual_notes,
    }


def _normalize_weekly_review_output(parsed: dict, metrics: dict) -> dict:
    recommended_action = metrics.get("recommended_action") or "progress_as_planned"
    raw_findings = parsed.get("key_findings")
    key_findings = []
    if isinstance(raw_findings, list):
        key_findings = [_as_string(item) for item in raw_findings]
        key_findings = [item for item in key_findings if item]

    if not key_findings:
        key_findings = _build_default_weekly_key_findings(metrics)

    raw_recommendation = _as_string(parsed.get("adaptation_recommendation"))
    adaptation_recommendation = raw_recommendation if raw_recommendation == recommended_action else recommended_action

    return {
        "summary": _as_string(parsed.get("summary")) or _build_default_weekly_summary(metrics),
        "key_findings": key_findings[:4],
        "adaptation_recommendation": adaptation_recommendation,
        "next_week_focus": _as_string(parsed.get("next_week_focus")) or _build_default_next_week_focus(metrics),
        "coach_note": _as_string(parsed.get("coach_note")),
    }


def _apply_weekly_review_to_evaluation(
    *,
    evaluation: WeeklyEvaluation,
    metrics: dict,
    review_output: dict,
    model: str,
    raw_output: str,
) -> None:
    trend = _enum_member_from_value(ProgressTrend, metrics.get("trend")) or ProgressTrend.STABLE
    risk_level = _enum_member_from_value(RiskLevel, metrics.get("risk_level")) or RiskLevel.LOW

    evaluation.completion_rate = metrics.get("completion_rate")
    evaluation.total_distance_km = metrics.get("actual_distance_km")
    evaluation.planned_distance_km = metrics.get("planned_distance_km")
    evaluation.actual_distance_km = metrics.get("actual_distance_km")
    evaluation.avg_pace = metrics.get("avg_pace_sec_per_km")
    evaluation.avg_compliance_score = metrics.get("avg_compliance_score")
    evaluation.fatigue_score = metrics.get("fatigue_score")
    evaluation.planned_session_count = metrics.get("planned_session_count")
    evaluation.completed_session_count = metrics.get("completed_session_count")
    evaluation.partial_session_count = metrics.get("partial_session_count")
    evaluation.skipped_session_count = metrics.get("skipped_session_count")
    evaluation.skipped_key_session_count = metrics.get("skipped_key_session_count")
    evaluation.planned_load = metrics.get("planned_load")
    evaluation.actual_load = metrics.get("actual_load")
    evaluation.distance_completion_ratio = metrics.get("distance_completion_ratio")
    evaluation.load_completion_ratio = metrics.get("load_completion_ratio")
    evaluation.trend = trend
    evaluation.risk_level = risk_level
    evaluation.summary = review_output.get("summary")
    evaluation.adaptation_recommendation = review_output.get("adaptation_recommendation")
    evaluation.key_findings = review_output.get("key_findings") or []
    evaluation.next_week_focus = review_output.get("next_week_focus")
    evaluation.coach_note = review_output.get("coach_note")
    evaluation.metrics_snapshot = metrics
    evaluation.llm_output = {
        "raw_output": raw_output,
        "parsed": review_output,
    }
    evaluation.model = model
    evaluation.generated_at = datetime.now(timezone.utc)
    evaluation.is_stale = False


def _recommend_weekly_adaptation_action(
    *,
    week: TrainingWeek,
    completion_rate: float | None,
    distance_completion_ratio: float | None,
    load_completion_ratio: float | None,
    skipped_key_session_count: int,
    partial_session_count: int,
) -> str:
    completion = completion_rate if completion_rate is not None else 0.0
    distance = distance_completion_ratio if distance_completion_ratio is not None else completion
    high_effort = load_completion_ratio is not None and load_completion_ratio > 1.15

    if (
        (week.phase or "").lower() == TrainingPhase.BASE.value
        and (completion < 0.85 or distance < 0.85)
        and skipped_key_session_count > 0
    ):
        return "extend_base"
    if completion < 0.70 or distance < 0.75 or skipped_key_session_count >= 2:
        return "reduce_load"
    if high_effort or completion < 0.85 or distance < 0.90 or skipped_key_session_count > 0 or partial_session_count > 0:
        return "hold_load"
    return "progress_as_planned"


def _classify_weekly_trend(
    *,
    completion_rate: float | None,
    distance_completion_ratio: float | None,
    recommended_action: str,
) -> ProgressTrend:
    completion = completion_rate if completion_rate is not None else 0.0
    distance = distance_completion_ratio if distance_completion_ratio is not None else completion

    if recommended_action in {"reduce_load", "extend_base"} or completion < 0.70 or distance < 0.75:
        return ProgressTrend.DECLINING
    if completion >= 0.90 and distance >= 0.90 and recommended_action == "progress_as_planned":
        return ProgressTrend.IMPROVING
    return ProgressTrend.STABLE


def _classify_weekly_risk(
    *,
    recommended_action: str,
    fatigue_score: float,
    skipped_key_session_count: int,
    load_completion_ratio: float | None,
) -> RiskLevel:
    if recommended_action == "reduce_load" or fatigue_score >= 70 or skipped_key_session_count >= 2:
        return RiskLevel.HIGH
    if (
        recommended_action in {"hold_load", "extend_base"}
        or fatigue_score >= 50
        or skipped_key_session_count > 0
        or (load_completion_ratio is not None and load_completion_ratio > 1.15)
    ):
        return RiskLevel.MEDIUM
    return RiskLevel.LOW


def _calculate_weekly_fatigue_score(
    *,
    avg_rpe: float | None,
    load_completion_ratio: float | None,
    partial_count: int,
    skipped_count: int,
    planned_count: int,
) -> float:
    score = 25.0
    if avg_rpe is not None:
        score += max(avg_rpe - 5.0, 0.0) * 8.0
    if load_completion_ratio is not None and load_completion_ratio > 1.0:
        score += min((load_completion_ratio - 1.0) * 80.0, 20.0)
    if planned_count > 0:
        score += (partial_count / planned_count) * 15.0
        score += (skipped_count / planned_count) * 20.0
    return round(max(0.0, min(score, 100.0)), 1)


def _calculate_weighted_average_actual_pace(sessions: list[TrainingSession]) -> float | None:
    weighted_seconds = 0.0
    weighted_distance = 0.0
    for session in sessions:
        if session.actual_avg_pace_sec_per_km is None:
            continue
        actual_distance = _get_session_actual_distance_km(session)
        if actual_distance <= 0:
            continue
        weighted_seconds += float(session.actual_avg_pace_sec_per_km) * actual_distance
        weighted_distance += actual_distance

    if weighted_distance <= 0:
        return None
    return round(weighted_seconds / weighted_distance, 1)


def _calculate_average_actual_rpe(sessions: list[TrainingSession]) -> float | None:
    values = [float(session.actual_rpe) for session in sessions if session.actual_rpe is not None]
    if not values:
        return None
    return round(sum(values) / len(values), 1)


def _build_default_weekly_summary(metrics: dict) -> str:
    completion_rate = metrics.get("completion_rate")
    distance_ratio = metrics.get("distance_completion_ratio")
    action = metrics.get("recommended_action") or "progress_as_planned"
    completion_text = f"{round(completion_rate * 100)}%" if completion_rate is not None else "belum terukur"
    distance_text = f"{round(distance_ratio * 100)}%" if distance_ratio is not None else "belum terukur"
    return (
        f"Minggu ini mencapai completion {completion_text} dan rasio jarak {distance_text}. "
        f"Rekomendasi adaptasi berikutnya adalah {action.replace('_', ' ')}."
    )


def _build_default_weekly_key_findings(metrics: dict) -> list[str]:
    findings = [
        f"{metrics.get('completed_session_count', 0)} dari {metrics.get('planned_session_count', 0)} sesi selesai penuh.",
        f"Volume aktual {metrics.get('actual_distance_km', 0)} km dari rencana {metrics.get('planned_distance_km', 0)} km.",
    ]
    skipped_key_count = metrics.get("skipped_key_session_count", 0)
    if skipped_key_count:
        findings.append(f"{skipped_key_count} key session terlewat dan perlu memengaruhi adaptasi minggu berikutnya.")
    return findings


def _build_default_next_week_focus(metrics: dict) -> str:
    action = metrics.get("recommended_action")
    if action == "reduce_load":
        return "Turunkan beban dan prioritaskan sesi easy agar konsistensi kembali stabil."
    if action == "extend_base":
        return "Perpanjang fokus base dengan volume konservatif sebelum menaikkan intensitas."
    if action == "hold_load":
        return "Tahan kenaikan beban dan pastikan key session berikutnya bisa dieksekusi dengan kualitas baik."
    return "Lanjutkan progres sesuai rencana sambil menjaga easy run tetap ringan."


def _get_non_rest_sessions(week: TrainingWeek) -> list[TrainingSession]:
    return [
        session
        for session in week.sessions
        if (session.session_type or "").lower() != SessionType.REST.value
    ]


def _is_key_training_session(session: TrainingSession) -> bool:
    return (
        (session.priority or "").lower() == SessionPriority.HIGH.value
        or (session.session_type or "").lower() in KEY_SESSION_TYPES
    )


def _mark_week_review_stale(db: Session, week_id: int) -> None:
    evaluation = db.scalar(select(WeeklyEvaluation).where(WeeklyEvaluation.week_id == week_id))
    if evaluation is not None:
        evaluation.is_stale = True


def _format_optional_range(start, end) -> str | None:
    if start is None and end is None:
        return None
    return f"{start if start is not None else '-'}-{end if end is not None else '-'}"


def _round_optional(value, digits: int):
    if value is None:
        return None
    return round(float(value), digits)


def _enum_member_from_value(enum_class, value):
    if isinstance(value, enum_class):
        return value
    text = _as_string(value)
    if text is None:
        return None
    normalized = text.strip().lower()
    for member in enum_class:
        if member.value == normalized or member.name.lower() == normalized:
            return member
    return None


def _inject_actuals_from_planned(session: TrainingSession, payload: TrainingSessionUpdateRequest) -> None:
    effective_status = _normalize_enum_value(payload.status, SessionStatus) or (session.status or "").lower()
    if effective_status not in {SessionStatus.COMPLETED.value, SessionStatus.PARTIAL.value}:
        raise ValueError("use_planned_values_as_actual can only be used with completed or partial sessions")

    distance_ratio = payload.distance_ratio
    if distance_ratio is None:
        distance_ratio = 0.6 if effective_status == SessionStatus.PARTIAL.value else 1.0

    duration_ratio = payload.duration_ratio if payload.duration_ratio is not None else distance_ratio

    if "actual_distance_km" not in payload.model_fields_set and session.planned_distance_km is not None:
        session.actual_distance_km = round(float(session.planned_distance_km) * float(distance_ratio), 2)

    if "actual_duration_min" not in payload.model_fields_set and session.planned_duration_min is not None:
        session.actual_duration_min = round(float(session.planned_duration_min) * float(duration_ratio), 1)

    if "actual_rpe" not in payload.model_fields_set:
        inferred_rpe = _infer_demo_actual_rpe(session)
        if inferred_rpe is not None:
            session.actual_rpe = inferred_rpe

    if "actual_avg_hr" not in payload.model_fields_set:
        inferred_hr = _infer_demo_actual_avg_hr(session)
        if inferred_hr is not None:
            session.actual_avg_hr = inferred_hr

    if "actual_avg_pace" not in payload.model_fields_set:
        inferred_pace = _infer_demo_actual_avg_pace(session)
        if inferred_pace is not None:
            session.actual_avg_pace = inferred_pace
            session.actual_avg_pace_sec_per_km = _pace_to_seconds_per_km(inferred_pace)

    if "actual_notes" not in payload.model_fields_set and session.actual_notes is None:
        session.actual_notes = "Injected from planned session for demo."


def _resolve_attached_activity_status(session: TrainingSession, override_status) -> str:
    normalized_override = _normalize_enum_value(override_status, SessionStatus)
    if normalized_override is not None:
        return normalized_override

    distance_ratio = _get_session_distance_completion_ratio(session)
    if distance_ratio is not None:
        if distance_ratio >= 0.9:
            return SessionStatus.COMPLETED.value
        return SessionStatus.PARTIAL.value

    duration_ratio = _get_session_duration_completion_ratio(session)
    if duration_ratio is not None:
        if duration_ratio >= 0.9:
            return SessionStatus.COMPLETED.value
        return SessionStatus.PARTIAL.value

    return SessionStatus.COMPLETED.value


def _resolve_training_week_date_range(plan: TrainingPlan, week_number: int) -> tuple[date, date]:
    if plan.goal_date is None:
        raise ValueError("Training plan goal date is required")
    if week_number < 1:
        raise ValueError("Training week number must be at least 1")
    if plan.duration_weeks < 1:
        raise ValueError("Training plan duration must be at least 1 week")

    week_offset = max(plan.duration_weeks - week_number, 0)
    last_week_start = plan.goal_date - timedelta(days=6)
    week_start = last_week_start - timedelta(days=week_offset * 7)
    week_end = week_start + timedelta(days=6)
    return week_start, week_end


def _normalize_activity_date(value) -> date:
    if value is None:
        raise ValueError("Activity start date is missing")
    if isinstance(value, date) and not hasattr(value, "date"):
        return value
    return value.date()


def _calculate_activity_pace_sec_per_km(activity) -> int | None:
    distance_m = _as_float(getattr(activity, "distance", None))
    moving_time_s = _as_float(getattr(activity, "moving_time", None))
    if distance_m is None or distance_m <= 0 or moving_time_s is None or moving_time_s <= 0:
        return None
    return round(moving_time_s / (distance_m / 1000.0))


def _infer_demo_actual_rpe(session: TrainingSession) -> int | None:
    if session.target_rpe_min is not None and session.target_rpe_max is not None:
        return round((float(session.target_rpe_min) + float(session.target_rpe_max)) / 2)
    if session.target_rpe_max is not None:
        return int(session.target_rpe_max)
    if session.target_rpe_min is not None:
        return int(session.target_rpe_min)
    return None


def _infer_demo_actual_avg_hr(session: TrainingSession) -> float | None:
    if session.target_hr_min is not None and session.target_hr_max is not None:
        return round((float(session.target_hr_min) + float(session.target_hr_max)) / 2, 1)
    if session.target_hr_max is not None:
        return float(session.target_hr_max)
    if session.target_hr_min is not None:
        return float(session.target_hr_min)
    return None


def _infer_demo_actual_avg_pace(session: TrainingSession) -> str | None:
    if session.target_pace_min_sec_per_km is not None and session.target_pace_max_sec_per_km is not None:
        midpoint = round(
            (float(session.target_pace_min_sec_per_km) + float(session.target_pace_max_sec_per_km)) / 2
        )
        return _seconds_per_km_to_pace(midpoint)
    if session.target_pace_max_sec_per_km is not None:
        return _seconds_per_km_to_pace(session.target_pace_max_sec_per_km)
    if session.target_pace_min_sec_per_km is not None:
        return _seconds_per_km_to_pace(session.target_pace_min_sec_per_km)
    return None


def _normalize_weeks_payload(
    *,
    parsed: dict,
    duration_weeks: int,
    profile,
    activity_summary: dict,
) -> list[dict]:
    raw_weeks = parsed.get("weeks")
    if not isinstance(raw_weeks, list) or not raw_weeks:
        raise llm_service.LLMServiceError("LLM training plan response must include a non-empty 'weeks' list")

    fallback_target = _derive_baseline_weekly_distance(profile, activity_summary)
    last_target = fallback_target
    weeks_payload: list[dict] = []

    for index in range(duration_weeks):
        raw_week = raw_weeks[index] if index < len(raw_weeks) and isinstance(raw_weeks[index], dict) else {}
        target_distance = _as_float(raw_week.get("target_distance_km") or raw_week.get("total_distance_km"))
        if target_distance is None or target_distance <= 0:
            target_distance = last_target

        normalized_week = {
            "week_number": index + 1,
            "phase": _normalize_enum_value(raw_week.get("phase"), TrainingPhase) or _default_phase_for_week(index + 1, duration_weeks),
            "target_distance_km": round(target_distance, 1),
            "focus": _as_string(raw_week.get("focus")),
            "notes": _as_string(raw_week.get("notes")),
        }
        weeks_payload.append(normalized_week)
        last_target = normalized_week["target_distance_km"]

    return weeks_payload


def _derive_baseline_weekly_distance(profile, activity_summary: dict) -> float:
    if profile.weekly_target_distance and profile.weekly_target_distance > 0:
        return round(float(profile.weekly_target_distance), 1)

    if activity_summary.get("has_activity_data"):
        active_weeks = max(1, int(activity_summary.get("active_weeks") or 1))
        total_distance = float(activity_summary.get("total_distance_km") or 0.0)
        if total_distance > 0:
            return round(total_distance / active_weeks, 1)

    running_days = max(1, int(profile.running_days_per_week or 3))
    return round(running_days * 5.0, 1)


def _default_phase_for_week(week_number: int, duration_weeks: int) -> str:
    if duration_weeks <= 3:
        if week_number == duration_weeks:
            return TrainingPhase.TAPER.value
        return TrainingPhase.BASE.value

    taper_start = max(duration_weeks - 1, 1)
    peak_start = max(duration_weeks - 3, 1)
    base_end = max(1, round(duration_weeks * 0.35))

    if week_number <= base_end:
        return TrainingPhase.BASE.value
    if week_number < peak_start:
        return TrainingPhase.BUILD.value
    if week_number < taper_start:
        return TrainingPhase.PEAK.value
    return TrainingPhase.TAPER.value


def _build_adaptation_context(*, plan: TrainingPlan, week: TrainingWeek) -> dict:
    original_phase = week.phase or TrainingPhase.BASE.value
    original_target_distance = round(week.target_distance_km or 0.0, 1)
    previous_week = _find_week(plan, week.week_number - 1) if week.week_number > 1 else None
    previous_metrics = _collect_week_metrics(previous_week)

    effective_phase = original_phase
    effective_target_distance = original_target_distance
    action = "start_as_planned" if previous_week is None else "progress_as_planned"
    reason = "Minggu pertama dimulai sesuai template awal plan."

    completion_rate = previous_metrics.get("completion_rate")
    distance_ratio = previous_metrics.get("distance_completion_ratio")
    load_ratio = previous_metrics.get("load_completion_ratio")
    skipped_key_session_count = previous_metrics.get("skipped_key_session_count", 0)
    feedback_flags = previous_metrics.get("feedback_flags") or {}
    high_effort = load_ratio is not None and load_ratio > 1.15

    if previous_week is not None:
        reason = "Minggu sebelumnya cukup baik, jadi progres minggu ini mengikuti template."

    if previous_week is not None and previous_metrics.get("has_sessions"):
        if feedback_flags.get("injury_or_pain_count", 0) > 0:
            action = "reduce_load"
            effective_target_distance = round(original_target_distance * 0.7, 1)
            reason = (
                "Catatan aktual minggu sebelumnya menunjukkan nyeri atau indikasi cedera, "
                "jadi beban minggu ini diturunkan agar pemulihan lebih aman."
            )
        elif feedback_flags.get("illness_count", 0) > 0:
            action = "reduce_load"
            effective_target_distance = round(original_target_distance * 0.8, 1)
            reason = (
                "Catatan aktual minggu sebelumnya menunjukkan kondisi tubuh kurang fit, "
                "jadi beban minggu ini diturunkan agar pemulihan tetap terjaga."
            )
        elif feedback_flags.get("excessive_fatigue_count", 0) > 0 and (
            (completion_rate is not None and completion_rate < 0.9)
            or (distance_ratio is not None and distance_ratio < 0.95)
            or high_effort
        ):
            action = "hold_load"
            effective_target_distance = round(original_target_distance * 0.9, 1)
            reason = (
                "Catatan aktual minggu sebelumnya menunjukkan kelelahan yang cukup terasa, "
                "jadi beban minggu ini ditahan lebih konservatif."
            )
        elif (
            (previous_week.phase or "").lower() == TrainingPhase.BASE.value
            and original_phase not in {TrainingPhase.BASE.value, TrainingPhase.TAPER.value}
            and (
                (completion_rate is not None and completion_rate < 0.85)
                or (distance_ratio is not None and distance_ratio < 0.85)
            )
        ):
            action = "extend_base"
            effective_phase = TrainingPhase.BASE.value
            effective_target_distance = round(
                min(
                    original_target_distance * 0.9 if original_target_distance > 0 else original_target_distance,
                    previous_week.target_distance_km or original_target_distance,
                ),
                1,
            )
            reason = (
                "Minggu base sebelumnya belum tercapai cukup baik, jadi fase base diperpanjang "
                "agar fondasi aerobik lebih kuat sebelum naik fase."
            )
        elif (
            (completion_rate is not None and completion_rate < 0.70)
            or (distance_ratio is not None and distance_ratio < 0.75)
        ):
            action = "reduce_load"
            effective_target_distance = round(original_target_distance * 0.85, 1)
            reason = (
                "Minggu sebelumnya terlihat terlalu berat atau target belum tercapai, "
                "jadi beban minggu ini diturunkan agar pemulihan dan konsistensi lebih terjaga."
            )
        elif high_effort:
            action = "hold_load"
            effective_target_distance = round(original_target_distance * 0.95, 1)
            reason = (
                "Minggu sebelumnya secara volume terlihat tercapai, tetapi effort aktual lebih tinggi "
                "dari rencana, jadi beban minggu ini ditahan sedikit lebih konservatif."
            )
        elif (
            (completion_rate is not None and completion_rate < 0.85)
            or (distance_ratio is not None and distance_ratio < 0.90)
            or skipped_key_session_count > 0
        ):
            action = "hold_load"
            effective_target_distance = round(original_target_distance * 0.95, 1)
            reason = (
                "Minggu sebelumnya belum cukup solid untuk naik sesuai rencana penuh, "
                "jadi beban minggu ini ditahan sedikit lebih konservatif."
            )

    return {
        "action": action,
        "reason": reason,
        "original_phase": original_phase,
        "effective_phase": effective_phase,
        "original_target_distance_km": original_target_distance,
        "effective_target_distance_km": max(effective_target_distance, 0.0),
        "previous_week_metrics": previous_metrics,
    }


def _build_session_feedback_context(sessions: list[TrainingSession]) -> dict:
    session_feedback: list[dict] = []
    injury_or_pain_count = 0
    excessive_fatigue_count = 0
    illness_count = 0

    for session in sessions:
        actual_notes = _as_string(session.actual_notes)
        if actual_notes is None:
            continue

        flags = _detect_feedback_flags(actual_notes)
        injury_or_pain_count += int(flags["injury_or_pain"])
        excessive_fatigue_count += int(flags["excessive_fatigue"])
        illness_count += int(flags["illness"])
        session_feedback.append(
            {
                "session_id": session.id,
                "day": session.day,
                "session_type": session.session_type,
                "status": session.status,
                "actual_notes": actual_notes,
                "flags": [name for name, active in flags.items() if active],
            }
        )

    return {
        "session_feedback": session_feedback,
        "feedback_flags": {
            "injury_or_pain_count": injury_or_pain_count,
            "excessive_fatigue_count": excessive_fatigue_count,
            "illness_count": illness_count,
            "has_concerning_feedback": bool(
                injury_or_pain_count or excessive_fatigue_count or illness_count
            ),
        },
    }


def _detect_feedback_flags(actual_notes: str) -> dict[str, bool]:
    normalized_notes = actual_notes.casefold()
    return {
        "injury_or_pain": any(pattern in normalized_notes for pattern in INJURY_NOTE_PATTERNS),
        "excessive_fatigue": any(pattern in normalized_notes for pattern in FATIGUE_NOTE_PATTERNS),
        "illness": any(pattern in normalized_notes for pattern in ILLNESS_NOTE_PATTERNS),
    }


def _collect_week_metrics(week: TrainingWeek | None) -> dict:
    if week is None:
        return {"has_previous_week": False, "has_sessions": False}

    non_rest_sessions = [
        session
        for session in week.sessions
        if (session.session_type or "").lower() != SessionType.REST.value
    ]
    completed_sessions = [session for session in non_rest_sessions if _is_session_completed(session)]
    planned_distance = sum(float(session.planned_distance_km or 0.0) for session in non_rest_sessions)
    actual_distance = sum(_get_session_actual_distance_km(session) for session in completed_sessions)
    skipped_key_sessions = [
        session.session_type
        for session in non_rest_sessions
        if (session.status or "").lower() == SessionStatus.SKIPPED.value
        and (session.session_type or "").lower() in KEY_SESSION_TYPES
    ]
    planned_load = sum(float(calculate_default_planned_load(session) or 0.0) for session in non_rest_sessions)
    actual_load = sum(float(calculate_actual_load(session) or 0.0) for session in completed_sessions)
    completion_points = sum(_get_session_completion_credit(session) for session in non_rest_sessions)
    feedback_context = _build_session_feedback_context(non_rest_sessions)

    completion_rate = None
    if non_rest_sessions:
        completion_rate = round(completion_points / len(non_rest_sessions), 2)

    distance_completion_ratio = None
    if planned_distance > 0:
        distance_completion_ratio = round(actual_distance / planned_distance, 2)

    load_completion_ratio = None
    if planned_load > 0 and actual_load > 0:
        load_completion_ratio = round(actual_load / planned_load, 2)

    return {
        "has_previous_week": True,
        "has_sessions": bool(non_rest_sessions),
        "week_number": week.week_number,
        "phase": week.phase,
        "planned_session_count": len(non_rest_sessions),
        "completed_session_count": len(completed_sessions),
        "completion_rate": completion_rate,
        "planned_distance_km": round(planned_distance, 1),
        "actual_distance_km": round(actual_distance, 1),
        "distance_completion_ratio": distance_completion_ratio,
        "planned_load": round(planned_load, 2),
        "actual_load": round(actual_load, 2),
        "load_completion_ratio": load_completion_ratio,
        "skipped_key_session_count": len(skipped_key_sessions),
        "skipped_key_sessions": skipped_key_sessions,
        "session_feedback": feedback_context["session_feedback"],
        "feedback_flags": feedback_context["feedback_flags"],
    }


def _apply_week_adaptation(week: TrainingWeek, adaptation_context: dict) -> None:
    week.phase = _normalize_enum_value(adaptation_context.get("effective_phase"), TrainingPhase) or week.phase
    effective_target = _as_float(adaptation_context.get("effective_target_distance_km"))
    if effective_target is not None:
        week.target_distance_km = effective_target
    week.adaptation_action = _as_string(adaptation_context.get("action"))
    week.adaptation_reason = _as_string(adaptation_context.get("reason"))


def _extract_sessions_payload(parsed: dict) -> list[dict]:
    sessions = parsed.get("sessions")
    if not isinstance(sessions, list) or not sessions:
        raise llm_service.LLMServiceError("LLM weekly session response must include a non-empty 'sessions' list")
    return sessions


def _align_sessions_with_preferred_days(*, profile, sessions_payload: list[dict]) -> list[dict]:
    normalized_sessions = [_clone_session_payload(session_payload) for session_payload in sessions_payload]
    preferred_days = _normalize_preferred_training_days(getattr(profile, "preferred_training_days", None))
    running_days_target = _resolve_running_days_target(profile, normalized_sessions)

    if running_days_target is not None and running_days_target > 0:
        normalized_sessions = _limit_non_rest_sessions(normalized_sessions, running_days_target)

    if not preferred_days:
        return normalized_sessions

    non_rest_indexes = [
        index
        for index, session_payload in enumerate(normalized_sessions)
        if not _is_rest_session_payload(session_payload)
    ]
    if not non_rest_indexes:
        return normalized_sessions

    desired_training_days = len(non_rest_indexes)
    preferred_ranks = [DAY_ORDER[day] for day in preferred_days]
    suggested_ranks = [
        DAY_ORDER[day]
        for day in (_normalize_day_name(normalized_sessions[index].get("day")) for index in non_rest_indexes)
        if day is not None
    ]
    selected_ranks = _select_training_day_ranks(
        preferred_ranks=preferred_ranks,
        desired_count=desired_training_days,
        suggested_ranks=suggested_ranks,
    )
    selected_days = [DAY_NAMES[rank - 1] for rank in sorted(selected_ranks)]

    ordered_non_rest_indexes = sorted(
        non_rest_indexes,
        key=lambda index: _session_schedule_sort_key(normalized_sessions[index], index),
    )
    for index, day in zip(ordered_non_rest_indexes, selected_days):
        normalized_sessions[index]["day"] = day

    rest_indexes = [
        index
        for index, session_payload in enumerate(normalized_sessions)
        if _is_rest_session_payload(session_payload)
    ]
    available_rest_days = [day for day in DAY_NAMES if day not in set(selected_days)]
    if rest_indexes and available_rest_days:
        for index, day in zip(
            sorted(rest_indexes, key=lambda item: _session_schedule_sort_key(normalized_sessions[item], item)),
            available_rest_days,
        ):
            normalized_sessions[index]["day"] = day

    return normalized_sessions


def _clone_session_payload(session_payload: dict) -> dict:
    cloned = dict(session_payload)
    blocks = session_payload.get("blocks")
    if isinstance(blocks, list):
        cloned["blocks"] = [dict(block) if isinstance(block, dict) else block for block in blocks]
    return cloned


def _resolve_running_days_target(profile, sessions_payload: list[dict]) -> int | None:
    running_days = _as_int(getattr(profile, "running_days_per_week", None))
    if running_days is not None and running_days > 0:
        return min(running_days, 7)

    non_rest_count = sum(1 for session_payload in sessions_payload if not _is_rest_session_payload(session_payload))
    return non_rest_count if non_rest_count > 0 else None


def _limit_non_rest_sessions(sessions_payload: list[dict], running_days_target: int) -> list[dict]:
    non_rest_indexes = [
        index
        for index, session_payload in enumerate(sessions_payload)
        if not _is_rest_session_payload(session_payload)
    ]
    if len(non_rest_indexes) <= running_days_target:
        return sessions_payload

    keep_indexes = {
        index
        for index in sorted(
            non_rest_indexes,
            key=lambda item: _session_keep_priority_sort_key(sessions_payload[item], item),
        )[:running_days_target]
    }

    normalized_sessions: list[dict] = []
    for index, session_payload in enumerate(sessions_payload):
        cloned = _clone_session_payload(session_payload)
        if index in non_rest_indexes and index not in keep_indexes:
            cloned = _convert_session_payload_to_rest(cloned)
        normalized_sessions.append(cloned)

    return normalized_sessions


def _convert_session_payload_to_rest(session_payload: dict) -> dict:
    return {
        "day": _normalize_day_name(session_payload.get("day")) or _as_string(session_payload.get("day")) or "unknown",
        "session_type": SessionType.REST.value,
        "priority": SessionPriority.LOW.value,
        "goal": "istirahat dan pemulihan",
        "planned_distance_km": None,
        "planned_duration_min": None,
        "planned_load": None,
        "target_pace_min": None,
        "target_pace_max": None,
        "target_hr_min": None,
        "target_hr_max": None,
        "target_rpe_min": None,
        "target_rpe_max": None,
        "guidance": "Fokus pada pemulihan agar tubuh siap untuk sesi berikutnya.",
        "success_hint": "Tubuh terasa lebih segar dan siap menjalani latihan berikutnya.",
        "blocks": [],
    }


def _normalize_preferred_training_days(value) -> list[str]:
    if not isinstance(value, list):
        return []

    normalized_days: list[str] = []
    seen_days: set[str] = set()
    for item in value:
        normalized_day = _normalize_day_name(item)
        if normalized_day is None or normalized_day in seen_days:
            continue
        seen_days.add(normalized_day)
        normalized_days.append(normalized_day)

    return sorted(normalized_days, key=lambda day: DAY_ORDER[day])


def _normalize_day_name(value) -> str | None:
    text = _as_string(value)
    if text is None:
        return None

    normalized = text.strip().lower()
    return normalized if normalized in DAY_ORDER else None


def _select_training_day_ranks(
    *,
    preferred_ranks: list[int],
    desired_count: int,
    suggested_ranks: list[int],
) -> list[int]:
    if desired_count <= 0:
        return []

    unique_preferred_ranks = sorted(set(preferred_ranks))
    if not unique_preferred_ranks:
        return []
    if desired_count == len(unique_preferred_ranks):
        return unique_preferred_ranks
    if desired_count > len(unique_preferred_ranks):
        remaining_ranks = [rank for rank in range(1, 8) if rank not in unique_preferred_ranks]
        additional_count = desired_count - len(unique_preferred_ranks)
        if additional_count >= len(remaining_ranks):
            return sorted(unique_preferred_ranks + remaining_ranks)

        best_extra_ranks: list[int] | None = None
        best_score: tuple | None = None
        for candidate in combinations(remaining_ranks, additional_count):
            candidate_ranks = sorted(unique_preferred_ranks + list(candidate))
            score = _score_training_day_candidate(candidate_ranks, suggested_ranks)
            if best_score is None or score > best_score:
                best_score = score
                best_extra_ranks = candidate_ranks

        return best_extra_ranks or sorted(unique_preferred_ranks + remaining_ranks[:additional_count])

    best_ranks: list[int] | None = None
    best_score: tuple | None = None

    for candidate in combinations(unique_preferred_ranks, desired_count):
        candidate_ranks = list(candidate)
        score = _score_training_day_candidate(candidate_ranks, suggested_ranks)
        if best_score is None or score > best_score:
            best_score = score
            best_ranks = candidate_ranks

    return best_ranks or unique_preferred_ranks[:desired_count]


def _score_training_day_candidate(candidate_ranks: list[int], suggested_ranks: list[int]) -> tuple:
    ordered = sorted(candidate_ranks)
    if len(ordered) == 1:
        gaps = [7]
    else:
        gaps = []
        for index, current_rank in enumerate(ordered):
            next_rank = ordered[(index + 1) % len(ordered)]
            gap = (next_rank - current_rank) % 7
            gaps.append(gap or 7)

    sorted_gaps = tuple(sorted(gaps, reverse=True))
    consecutive_count = sum(1 for gap in gaps if gap == 1)
    suggested_distance = 0
    if suggested_ranks:
        suggested_distance = sum(
            _circular_day_distance(current_rank, suggested_rank)
            for current_rank, suggested_rank in zip(ordered, sorted(suggested_ranks)[: len(ordered)])
        )

    return (
        min(gaps),
        -consecutive_count,
        sorted_gaps,
        -suggested_distance,
        tuple(-rank for rank in ordered),
    )


def _circular_day_distance(left: int, right: int) -> int:
    forward = (left - right) % 7
    backward = (right - left) % 7
    return min(forward, backward)


def _session_keep_priority_sort_key(session_payload: dict, index: int) -> tuple:
    session_type = _normalize_enum_value(session_payload.get("session_type") or session_payload.get("type"), SessionType)
    priority = _normalize_enum_value(session_payload.get("priority"), SessionPriority) or SessionPriority.MEDIUM.value
    return (
        PRIORITY_ORDER.get(priority, 99),
        SESSION_TYPE_KEEP_ORDER.get(session_type or SessionType.EASY_RUN.value, 99),
        DAY_ORDER.get(_normalize_day_name(session_payload.get("day")) or "", 99),
        index,
    )


def _session_schedule_sort_key(session_payload: dict, index: int) -> tuple:
    session_type = _normalize_enum_value(session_payload.get("session_type") or session_payload.get("type"), SessionType)
    return (
        DAY_ORDER.get(_normalize_day_name(session_payload.get("day")) or "", 99),
        SESSION_TYPE_SCHEDULE_ORDER.get(session_type or SessionType.EASY_RUN.value, 99),
        index,
    )


def _is_rest_session_payload(session_payload: dict) -> bool:
    session_type = _normalize_enum_value(session_payload.get("session_type") or session_payload.get("type"), SessionType)
    return session_type == SessionType.REST.value


def _complete_existing_active_plans(db: Session, user_id: int) -> None:
    stmt = (
        update(TrainingPlan)
        .where(
            TrainingPlan.user_id == user_id,
            TrainingPlan.status == TrainingPlanStatus.ACTIVE.value,
        )
        .values(status=TrainingPlanStatus.COMPLETED.value)
    )
    db.execute(stmt)


def _persist_training_plan_templates(
    *,
    db: Session,
    user_id: int,
    goal: str,
    goal_date: date,
    duration_weeks: int,
    weeks_payload: list[dict],
) -> TrainingPlan:
    plan = TrainingPlan(
        user_id=user_id,
        goal=goal,
        goal_date=goal_date,
        duration_weeks=duration_weeks,
        status=TrainingPlanStatus.ACTIVE.value,
    )
    db.add(plan)
    db.flush()

    for week_payload in weeks_payload:
        week = TrainingWeek(
            plan_id=plan.id,
            week_number=_as_int(week_payload.get("week_number")) or 0,
            phase=_normalize_enum_value(week_payload.get("phase"), TrainingPhase) or TrainingPhase.BASE.value,
            target_distance_km=_as_float(week_payload.get("target_distance_km")) or 0.0,
            focus=_as_string(week_payload.get("focus")),
            notes=_as_string(week_payload.get("notes")),
        )
        db.add(week)

    db.flush()
    return _sort_training_plan(plan)


def _replace_week_sessions(*, db: Session, week: TrainingWeek, sessions_payload: list[dict]) -> None:
    week.sessions.clear()
    db.flush()

    for session_payload in sessions_payload:
        session = _build_training_session(week_id=week.id, session_payload=session_payload)
        db.add(session)
        db.flush()

        for block_payload in session_payload.get("blocks") or []:
            block = _build_training_session_block(session_id=session.id, block_payload=block_payload)
            db.add(block)

    week.actual_distance_km = None
    _mark_week_review_stale(db, week.id)
    db.flush()
    _sort_week_sessions(week)


def _build_training_session(*, week_id: int, session_payload: dict) -> TrainingSession:
    target_payload = session_payload.get("target") or {}
    pace_payload = session_payload.get("pace") or {}
    effort_payload = session_payload.get("effort") or {}

    target_pace_min = _normalize_pace_text(
        session_payload.get("target_pace_min") or target_payload.get("pace_min") or pace_payload.get("min_per_km")
    )
    target_pace_max = _normalize_pace_text(
        session_payload.get("target_pace_max") or target_payload.get("pace_max") or pace_payload.get("max_per_km")
    )

    session = TrainingSession(
        week_id=week_id,
        day=_as_string(session_payload.get("day")) or "unknown",
        session_type=_normalize_enum_value(
            session_payload.get("session_type") or session_payload.get("type"),
            SessionType,
        ) or SessionType.EASY_RUN.value,
        priority=_normalize_enum_value(session_payload.get("priority"), SessionPriority) or SessionPriority.MEDIUM.value,
        goal=_as_string(session_payload.get("goal") or session_payload.get("purpose")),
        planned_distance_km=_as_float(
            session_payload.get("planned_distance_km")
            or target_payload.get("distance_km")
            or session_payload.get("distance_km")
        ),
        planned_duration_min=_as_float(session_payload.get("planned_duration_min")),
        planned_load=_as_float(session_payload.get("planned_load")),
        target_pace_min=target_pace_min,
        target_pace_max=target_pace_max,
        target_pace_min_sec_per_km=_pace_to_seconds_per_km(target_pace_min),
        target_pace_max_sec_per_km=_pace_to_seconds_per_km(target_pace_max),
        target_hr_min=_as_int(session_payload.get("target_hr_min") or target_payload.get("hr_min")),
        target_hr_max=_as_int(session_payload.get("target_hr_max") or target_payload.get("hr_max")),
        target_rpe_min=_as_int(
            session_payload.get("target_rpe_min") or target_payload.get("rpe_min") or effort_payload.get("rpe_min")
        ),
        target_rpe_max=_as_int(
            session_payload.get("target_rpe_max") or target_payload.get("rpe_max") or effort_payload.get("rpe_max")
        ),
        guidance=_as_string(session_payload.get("guidance")),
        success_hint=_as_string(
            session_payload.get("success_hint")
            or (session_payload.get("success_criteria") or {}).get("primary")
        ),
        status=SessionStatus.PLANNED.value,
    )
    session.planned_load = calculate_default_planned_load(session)
    return session


def _build_training_session_block(*, session_id: int, block_payload: dict) -> TrainingSessionBlock:
    pace_min = _normalize_pace_text(block_payload.get("pace_min"))
    pace_max = _normalize_pace_text(block_payload.get("pace_max"))
    return TrainingSessionBlock(
        session_id=session_id,
        order_index=_as_int(block_payload.get("order_index")) or 1,
        block_type=_normalize_enum_value(block_payload.get("block_type"), BlockType) or BlockType.WORK.value,
        repeat_count=_as_int(block_payload.get("repeat_count")),
        target_type=_normalize_enum_value(block_payload.get("target_type"), TargetType),
        target_value=_as_float(block_payload.get("target_value")),
        pace_min=pace_min,
        pace_max=pace_max,
        pace_min_sec_per_km=_pace_to_seconds_per_km(pace_min),
        pace_max_sec_per_km=_pace_to_seconds_per_km(pace_max),
        hr_min=_as_int(block_payload.get("hr_min")),
        hr_max=_as_int(block_payload.get("hr_max")),
        rpe_min=_as_int(block_payload.get("rpe_min")),
        rpe_max=_as_int(block_payload.get("rpe_max")),
        notes=_as_string(block_payload.get("notes")),
    )


def _refresh_week_actual_distance_km(week: TrainingWeek) -> None:
    completed_distance = sum(
        _get_session_actual_distance_km(session)
        for session in week.sessions
        if _is_session_completed(session)
    )
    week.actual_distance_km = round(completed_distance, 1) if completed_distance > 0 else None


def _is_session_completed(session: TrainingSession) -> bool:
    status = (session.status or "").lower()
    if session.actual_completed is not None:
        return bool(session.actual_completed)
    return status in {SessionStatus.COMPLETED.value, SessionStatus.PARTIAL.value}


def _get_session_completion_credit(session: TrainingSession) -> float:
    if not _is_session_completed(session):
        return 0.0

    distance_ratio = _get_session_distance_completion_ratio(session)
    if distance_ratio is not None:
        return max(0.0, min(distance_ratio, 1.0))

    duration_ratio = _get_session_duration_completion_ratio(session)
    if duration_ratio is not None:
        return max(0.0, min(duration_ratio, 1.0))

    return 0.0


def _get_session_actual_distance_km(session: TrainingSession) -> float:
    if session.actual_distance_km is not None:
        return float(session.actual_distance_km)

    estimated_distance = _estimate_session_actual_distance_from_duration(session)
    if estimated_distance is not None:
        return estimated_distance

    return 0.0


def _get_session_distance_completion_ratio(session: TrainingSession) -> float | None:
    planned_distance = _as_float(session.planned_distance_km)
    if planned_distance is None or planned_distance <= 0:
        return None
    actual_distance = _get_session_actual_distance_km(session)
    return actual_distance / planned_distance


def _get_session_duration_completion_ratio(session: TrainingSession) -> float | None:
    planned_duration = _as_float(session.planned_duration_min)
    actual_duration = _as_float(session.actual_duration_min)
    if planned_duration is None or planned_duration <= 0 or actual_duration is None:
        return None
    return actual_duration / planned_duration


def _estimate_session_actual_distance_from_duration(session: TrainingSession) -> float | None:
    planned_distance = _as_float(session.planned_distance_km)
    planned_duration = _as_float(session.planned_duration_min)
    actual_duration = _as_float(session.actual_duration_min)

    if (
        planned_distance is None
        or planned_distance <= 0
        or planned_duration is None
        or planned_duration <= 0
        or actual_duration is None
    ):
        return None

    estimated_ratio = max(actual_duration / planned_duration, 0.0)
    return round(planned_distance * estimated_ratio, 2)


def _get_training_plan_for_generation(db: Session, plan_id: int) -> TrainingPlan | None:
    stmt = (
        select(TrainingPlan)
        .options(
            selectinload(TrainingPlan.weeks)
            .selectinload(TrainingWeek.sessions)
            .selectinload(TrainingSession.blocks),
            joinedload(TrainingPlan.user).joinedload(User.profile),
        )
        .where(TrainingPlan.id == plan_id)
    )
    return _sort_training_plan(db.scalar(stmt))


def _get_training_week_for_review(db: Session, week_id: int) -> TrainingWeek | None:
    stmt = (
        select(TrainingWeek)
        .options(
            joinedload(TrainingWeek.plan)
            .joinedload(TrainingPlan.user)
            .joinedload(User.profile),
            selectinload(TrainingWeek.sessions).joinedload(TrainingSession.linked_activity),
            selectinload(TrainingWeek.sessions).selectinload(TrainingSession.blocks),
            joinedload(TrainingWeek.evaluation),
        )
        .where(TrainingWeek.id == week_id)
    )
    week = db.scalar(stmt)
    if week is not None:
        _sort_week_sessions(week)
    return week


def _base_training_plan_query():
    return select(TrainingPlan).options(
        selectinload(TrainingPlan.weeks)
        .joinedload(TrainingWeek.evaluation),
        selectinload(TrainingPlan.weeks)
        .selectinload(TrainingWeek.sessions)
        .joinedload(TrainingSession.linked_activity),
        selectinload(TrainingPlan.weeks)
        .selectinload(TrainingWeek.sessions)
        .selectinload(TrainingSession.blocks),
    )


def _find_week(plan: TrainingPlan | None, week_number: int) -> TrainingWeek | None:
    if plan is None:
        return None
    for week in plan.weeks:
        if week.week_number == week_number:
            return week
    return None


def _week_has_sessions(week: TrainingWeek) -> bool:
    return bool(week.sessions)


def _sort_training_plan(plan: TrainingPlan | None) -> TrainingPlan | None:
    if plan is None:
        return None

    plan.weeks = sorted(plan.weeks, key=lambda item: item.week_number or 0)
    for week in plan.weeks:
        _sort_week_sessions(week)
    return plan


def _sort_week_sessions(week: TrainingWeek) -> None:
    week.sessions = sorted(
        week.sessions,
        key=lambda item: (DAY_ORDER.get((item.day or "").lower(), 99), item.id or 0),
    )
    for session in week.sessions:
        session.blocks = sorted(session.blocks, key=lambda item: (item.order_index or 0, item.id or 0))


def _normalize_enum_value(value, enum_class):
    if isinstance(value, Enum):
        raw_value = value.value
    else:
        raw_value = value

    if isinstance(raw_value, enum_class):
        return raw_value.value

    text = _as_string(raw_value)
    if text is None:
        return None

    normalized = text.strip().lower()
    for member in enum_class:
        if member.value == normalized:
            return member.value
    return None


def _as_string(value) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _as_int(value) -> int | None:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _as_float(value) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _normalize_pace_text(value) -> str | None:
    text = _as_string(value)
    if text is None:
        return None

    normalized = text.replace("'", ":")
    match = PACE_PATTERN.search(normalized)
    if not match:
        return text

    minutes = int(match.group("minutes"))
    seconds = int(match.group("seconds"))
    return f"{minutes}:{seconds:02d}"


def _pace_to_seconds_per_km(value) -> int | None:
    text = _normalize_pace_text(value)
    if text is None:
        return None

    match = PACE_PATTERN.search(text)
    if not match:
        return None

    minutes = int(match.group("minutes"))
    seconds = int(match.group("seconds"))
    return (minutes * 60) + seconds


def _seconds_per_km_to_pace(value: int | float | None) -> str | None:
    if value is None:
        return None
    total_seconds = int(round(float(value)))
    minutes = total_seconds // 60
    seconds = total_seconds % 60
    return f"{minutes}:{seconds:02d}"
