import requests
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.schemas.activity import (
    ActivityDetailResponse,
    ActivityResponse,
    ActivitySummaryResponse,
    ActivityTokenUsageComparisonResponse,
    ManualActivityCreate,
    StravaBulkImportRequest,
    StravaBulkImportResponse,
)
from app.schemas.activity_analysis import (
    ActivityAnalysisContextResponse,
    ActivityAnalyzeRequest,
    ActivityAnalyzeResponse,
    ActivityHeartRateZoneChartResponse,
)
from app.services import activity_service, llm_service, user_service
from app.services import activity_analysis_service

router = APIRouter(prefix="/activities", tags=["activities"])


@router.post("/import-strava", response_model=StravaBulkImportResponse)
def import_strava_activities(payload: StravaBulkImportRequest, db: Session = Depends(get_db)):
    user = user_service.get_user_by_id(db, payload.user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    access_token = payload.access_token or user.access_token
    if not access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Access token is required. Login first or provide access_token in request body",
        )

    try:
        payload = payload.model_copy(update={"access_token": access_token})
        return activity_service.import_strava_activities(db, payload)
    except requests.HTTPError as exc:
        detail = "Failed to fetch activities from Strava"
        if exc.response is not None:
            detail = exc.response.text or detail
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=detail) from exc


@router.post("/manual", response_model=ActivityResponse, status_code=status.HTTP_201_CREATED)
def create_manual_activity(payload: ManualActivityCreate, db: Session = Depends(get_db)):
    user = user_service.get_user_by_id(db, payload.user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    try:
        return activity_service.create_manual_activity(db, payload)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Activity with this Strava activity ID already exists",
        ) from exc


@router.get("", response_model=list[ActivityResponse])
def list_activities(
    user_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    user = user_service.get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    return activity_service.list_activities_by_user(db, user_id=user_id, limit=limit, offset=offset)


@router.get("/summary", response_model=ActivitySummaryResponse)
def get_activity_summary(
    user_id: int,
    period_days: int = Query(default=28, ge=1, le=365),
    db: Session = Depends(get_db),
):
    user = user_service.get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    return activity_service.build_activity_summary(db, user_id=user_id, period_days=period_days)


@router.get("/{activity_id}/analysis-context", response_model=ActivityAnalysisContextResponse)
def get_activity_analysis_context(activity_id: int, db: Session = Depends(get_db)):
    activity = activity_service.get_activity_by_id(db, activity_id)
    if activity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")

    context = activity_analysis_service.build_activity_analysis_context(activity)
    return activity_analysis_service.build_public_activity_context(context)


@router.get("/{activity_id}/heart-rate-zones", response_model=ActivityHeartRateZoneChartResponse)
def get_activity_heart_rate_zones(activity_id: int, db: Session = Depends(get_db)):
    activity = activity_service.get_activity_by_id(db, activity_id)
    if activity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")

    return activity_analysis_service.build_activity_heart_rate_zone_chart(activity)


@router.get("/{activity_id}/token-usage-comparison", response_model=ActivityTokenUsageComparisonResponse)
def get_activity_token_usage_comparison(activity_id: int, db: Session = Depends(get_db)):
    activity = activity_service.get_activity_by_id(db, activity_id)
    if activity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")

    detail_response = ActivityDetailResponse.model_validate(activity)
    raw_detail_payload = detail_response.model_dump(mode="json", exclude={"token_usage"})
    analysis_context = activity_analysis_service.build_activity_analysis_context(activity)

    return activity_analysis_service.build_activity_token_usage_comparison(
        raw_activity_detail=raw_detail_payload,
        analysis_context=analysis_context,
    )


@router.post("/{activity_id}/analyze", response_model=ActivityAnalyzeResponse)
def analyze_activity(
    activity_id: int,
    payload: ActivityAnalyzeRequest,
    db: Session = Depends(get_db),
):
    activity = activity_service.get_activity_by_id(db, activity_id)
    if activity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")

    context = activity_analysis_service.build_activity_analysis_context(activity)
    llm_request = activity_analysis_service.build_public_activity_context(context)

    try:
        llm_result = llm_service.analyze_json_prompt(
            prompt=llm_request["prompt"],
            context=llm_request["context"],
            model=payload.model,
        )
    except llm_service.LLMServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return {
        "model": llm_result["model"],
        "raw_output": llm_result["raw_output"],
        "parsed_output": llm_result["parsed"],
        "context": llm_request["context"] if payload.include_context else None,
    }


@router.get("/{activity_id}", response_model=ActivityDetailResponse)
def get_activity(activity_id: int, db: Session = Depends(get_db)):
    activity = activity_service.get_activity_by_id(db, activity_id)
    if activity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")

    detail_response = ActivityDetailResponse.model_validate(activity)
    raw_detail_payload = detail_response.model_dump(mode="json", exclude={"token_usage"})
    token_usage = activity_analysis_service.build_raw_activity_detail_token_usage(
        raw_activity_detail=raw_detail_payload,
    )

    return {
        **raw_detail_payload,
        "token_usage": token_usage,
    }
