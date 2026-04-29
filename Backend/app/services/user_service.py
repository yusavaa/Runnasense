from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.profile import UserProfile
from app.models.user import User
from app.schemas.user import UserCreate, UserProfileUpsert, UserUpdate


def get_user_by_id(db: Session, user_id: int) -> User | None:
    stmt = select(User).options(joinedload(User.profile)).where(User.id == user_id)
    return db.scalar(stmt)


def get_user_by_strava_athlete_id(db: Session, strava_athlete_id: int) -> User | None:
    stmt = (
        select(User)
        .options(joinedload(User.profile))
        .where(User.strava_athlete_id == strava_athlete_id)
    )
    return db.scalar(stmt)


def create_user(db: Session, payload: UserCreate) -> User:
    user = User(**payload.model_dump())
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def update_user(db: Session, user: User, payload: UserUpdate) -> User:
    data = payload.model_dump(exclude_unset=True)

    for field, value in data.items():
        setattr(user, field, value)

    db.commit()
    db.refresh(user)
    return user


def upsert_strava_user(db: Session, athlete_data: dict) -> User:
    strava_athlete_id = athlete_data["id"]
    user = get_user_by_strava_athlete_id(db, strava_athlete_id)

    if user is None:
        payload = UserCreate(
            strava_athlete_id=strava_athlete_id,
            username=athlete_data.get("username"),
            first_name=athlete_data.get("firstname"),
            last_name=athlete_data.get("lastname"),
            sex=athlete_data.get("sex"),
        )
        return create_user(db, payload)

    user.username = athlete_data.get("username")
    user.first_name = athlete_data.get("firstname")
    user.last_name = athlete_data.get("lastname")
    user.sex = athlete_data.get("sex")

    db.commit()
    db.refresh(user)
    return user


def save_strava_tokens(
    db: Session,
    user: User,
    access_token: str,
    refresh_token: str,
    expires_at: int,
) -> User:
    user.access_token = access_token
    user.refresh_token = refresh_token
    user.token_expires_at = expires_at

    db.commit()
    db.refresh(user)
    return user


def disconnect_strava(db: Session, user: User) -> User:
    user.access_token = None
    user.refresh_token = None
    user.token_expires_at = None

    db.commit()
    db.refresh(user)
    return user


def upsert_user_profile(db: Session, user: User, payload: UserProfileUpsert) -> UserProfile:
    profile = user.profile
    data = payload.model_dump(exclude_unset=True)

    if profile is None:
        profile = UserProfile(user_id=user.id, **data)
        db.add(profile)
    else:
        for field, value in data.items():
            setattr(profile, field, value)

    db.commit()
    db.refresh(profile)
    return profile
