from pydantic import BaseModel
from typing import Optional


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    expires_at: int
    user_id: Optional[int] = None
    athlete_id: Optional[int] = None
