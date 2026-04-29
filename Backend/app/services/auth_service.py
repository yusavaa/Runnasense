import base64
import json
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import requests
from app.core.config import (
    FRONTEND_APP_URL,
    STRAVA_CLIENT_ID,
    STRAVA_CLIENT_SECRET,
    STRAVA_REDIRECT_URI,
)

STRAVA_BASE_URL = "https://www.strava.com/api/v3"


def get_auth_url(next_url: str | None = None):
    params = {
        "client_id": STRAVA_CLIENT_ID,
        "response_type": "code",
        "redirect_uri": STRAVA_REDIRECT_URI,
        "approval_prompt": "auto",
        "scope": "activity:read_all",
    }
    resolved_next_url = _normalize_callback_url(next_url) or _default_callback_url()
    if resolved_next_url is not None:
        params["state"] = _encode_state({"next_url": resolved_next_url})
    return f"https://www.strava.com/oauth/authorize?{urlencode(params)}"


def exchange_token(code: str):
    response = requests.post(
        "https://www.strava.com/oauth/token",
        data={
            "client_id": STRAVA_CLIENT_ID,
            "client_secret": STRAVA_CLIENT_SECRET,
            "code": code,
            "grant_type": "authorization_code"
        },
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def refresh_token(refresh_token: str):
    response = requests.post(
        "https://www.strava.com/oauth/token",
        data={
            "client_id": STRAVA_CLIENT_ID,
            "client_secret": STRAVA_CLIENT_SECRET,
            "grant_type": "refresh_token",
            "refresh_token": refresh_token
        },
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def get_activities(access_token: str, page: int = 1, per_page: int = 30):
    response = requests.get(
        f"{STRAVA_BASE_URL}/athlete/activities",
        headers={"Authorization": f"Bearer {access_token}"},
        params={"page": page, "per_page": per_page},
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def get_activity_detail(access_token: str, activity_id: str | int):
    response = requests.get(
        f"{STRAVA_BASE_URL}/activities/{activity_id}",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def get_activity_streams(access_token: str, activity_id: str | int, keys: list[str]):
    response = requests.get(
        f"{STRAVA_BASE_URL}/activities/{activity_id}/streams",
        headers={"Authorization": f"Bearer {access_token}"},
        params={"keys": ",".join(keys), "key_by_type": "true"},
        timeout=30,
    )
    response.raise_for_status()
    return response.json()


def build_frontend_success_url(*, state: str | None, user_id: int, athlete_id: int) -> str | None:
    payload = _decode_state(state)
    callback_url = _normalize_callback_url(payload.get("next_url")) or _default_callback_url()
    if callback_url is None:
        return None

    parsed = urlparse(callback_url)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query.update(
        {
            "login": "success",
            "user_id": str(user_id),
            "athlete_id": str(athlete_id),
        }
    )
    return urlunparse(parsed._replace(query=urlencode(query)))


def _encode_state(payload: dict) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_state(state: str | None) -> dict:
    if not state:
        return {}

    try:
        padding = "=" * (-len(state) % 4)
        raw = base64.urlsafe_b64decode(f"{state}{padding}".encode("ascii"))
        payload = json.loads(raw.decode("utf-8"))
    except (ValueError, json.JSONDecodeError):
        return {}

    if not isinstance(payload, dict):
        return {}
    return payload


def _default_callback_url() -> str | None:
    normalized_base = _normalize_base_url(FRONTEND_APP_URL)
    if normalized_base is None:
        return None
    return f"{normalized_base}/auth/callback"


def _normalize_callback_url(value: str | None) -> str | None:
    parsed = _parse_http_url(value)
    if parsed is None:
        return None
    return parsed.geturl()


def _normalize_base_url(value: str | None) -> str | None:
    parsed = _parse_http_url(value)
    if parsed is None:
        return None
    normalized_path = parsed.path.rstrip("/")
    return parsed._replace(path=normalized_path, query="", fragment="").geturl()


def _parse_http_url(value: str | None):
    if not value:
        return None

    parsed = urlparse(value.strip())
    if parsed.scheme not in {"http", "https"}:
        return None
    if not parsed.netloc:
        return None
    return parsed
