from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.schemas.training_plan import (
    TrainingSessionAttachActivityRequest,
    TrainingPlanGenerateRequest,
    TrainingPlanGenerateResponse,
    TrainingPlanResponse,
    TrainingWeekSessionGenerationContextResponse,
    TrainingSessionResponse,
    TrainingSessionUpdateRequest,
    TrainingSessionWeekActivitiesResponse,
    TrainingWeekGenerateSessionsRequest,
    TrainingWeekGenerateSessionsResponse,
    TrainingWeekReviewGenerateRequest,
    TrainingWeekReviewGenerateResponse,
)
from app.services import training_plan_service, user_service
from app.services.llm_service import LLMServiceError

router = APIRouter(prefix="/training-plans", tags=["training-plans"])


@router.post("/generate", response_model=TrainingPlanGenerateResponse, status_code=status.HTTP_201_CREATED)
def generate_training_plan(payload: TrainingPlanGenerateRequest, db: Session = Depends(get_db)):
    user = user_service.get_user_by_id(db, payload.user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.profile is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User profile is required before generating a training plan",
        )

    try:
        return training_plan_service.generate_training_plan(db, payload, user)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except LLMServiceError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        raise


@router.get("/active", response_model=TrainingPlanResponse)
def get_active_training_plan(user_id: int = Query(..., ge=1), db: Session = Depends(get_db)):
    plan = training_plan_service.get_active_training_plan(db, user_id=user_id)
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active training plan not found")
    return plan


@router.patch("/sessions/{session_id}", response_model=TrainingSessionResponse)
def update_training_session(
    session_id: int,
    payload: TrainingSessionUpdateRequest,
    db: Session = Depends(get_db),
):
    try:
        session = training_plan_service.update_training_session(db, session_id=session_id, payload=payload)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        raise

    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Training session not found")
    return session


@router.get("/sessions/{session_id}/week-activities", response_model=TrainingSessionWeekActivitiesResponse)
def list_training_session_week_activities(
    session_id: int,
    limit: int = Query(default=12, ge=1, le=50),
    db: Session = Depends(get_db),
):
    try:
        response = training_plan_service.list_session_week_activities(db, session_id=session_id, limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if response is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Training session not found")
    return response


@router.post("/sessions/{session_id}/attach-activity/{activity_id}", response_model=TrainingSessionResponse)
def attach_activity_to_training_session(
    session_id: int,
    activity_id: int,
    payload: TrainingSessionAttachActivityRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    try:
        session = training_plan_service.attach_activity_to_training_session(
            db,
            session_id=session_id,
            activity_id=activity_id,
            payload=payload,
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        raise

    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Training session not found")
    return session


@router.post("/weeks/{week_id}/review", response_model=TrainingWeekReviewGenerateResponse)
def generate_training_week_review(
    week_id: int,
    payload: TrainingWeekReviewGenerateRequest,
    db: Session = Depends(get_db),
):
    try:
        return training_plan_service.generate_weekly_review(
            db,
            week_id=week_id,
            force_regenerate=payload.force_regenerate,
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except LLMServiceError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        raise


@router.post("/{plan_id}/weeks/{week_number}/generate-sessions", response_model=TrainingWeekGenerateSessionsResponse)
def generate_training_week_sessions(
    plan_id: int,
    week_number: int,
    payload: TrainingWeekGenerateSessionsRequest,
    db: Session = Depends(get_db),
):
    try:
        return training_plan_service.generate_week_sessions(
            db,
            plan_id=plan_id,
            week_number=week_number,
            force_regenerate=payload.force_regenerate,
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except LLMServiceError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        raise


@router.get(
    "/{plan_id}/weeks/{week_number}/session-generation-context",
    response_model=TrainingWeekSessionGenerationContextResponse,
)
def get_training_week_session_generation_context(
    plan_id: int,
    week_number: int,
    db: Session = Depends(get_db),
):
    try:
        return training_plan_service.get_week_session_generation_context(
            db,
            plan_id=plan_id,
            week_number=week_number,
        )
    except ValueError as exc:
        detail = str(exc)
        status_code = (
            status.HTTP_404_NOT_FOUND
            if detail in {"Training plan not found", "Training week not found"}
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=status_code, detail=detail) from exc


@router.get("/{plan_id}", response_model=TrainingPlanResponse)
def get_training_plan(plan_id: int, db: Session = Depends(get_db)):
    plan = training_plan_service.get_training_plan_by_id(db, plan_id)
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Training plan not found")
    return plan
