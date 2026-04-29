from fastapi import APIRouter, Request, HTTPException, Depends
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.services import auth_service
from app.services import user_service
from app.schemas import auth

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/login")
def login(next_url: str | None = None):
    url = auth_service.get_auth_url(next_url=next_url)
    return RedirectResponse(url)


@router.get("/callback")
def callback(request: Request, db: Session = Depends(get_db)):
    code = request.query_params.get("code")

    if not code:
        raise HTTPException(status_code=400, detail="Code not provided")

    token_data = auth_service.exchange_token(code)
    athlete_data = token_data.get("athlete") or {}
    athlete_id = athlete_data.get("id")

    if athlete_id is None:
        raise HTTPException(status_code=502, detail="Athlete data not returned by Strava")

    user = user_service.upsert_strava_user(db, athlete_data)
    user_service.save_strava_tokens(
        db=db,
        user=user,
        access_token=token_data["access_token"],
        refresh_token=token_data["refresh_token"],
        expires_at=token_data["expires_at"],
    )

    payload = {
        "access_token": token_data["access_token"],
        "refresh_token": token_data["refresh_token"],
        "expires_at": token_data["expires_at"],
        "user_id": user.id,
        "athlete_id": athlete_id,
    }

    frontend_success_url = auth_service.build_frontend_success_url(
        state=request.query_params.get("state"),
        user_id=user.id,
        athlete_id=athlete_id,
    )
    if frontend_success_url is not None:
        return RedirectResponse(frontend_success_url)

    return auth.TokenResponse(**payload)
