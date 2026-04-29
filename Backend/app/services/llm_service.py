import json
import re
import time

import requests
try:
    import tiktoken
except ImportError:  # pragma: no cover
    tiktoken = None

from app.core.config import (
    LLM_API_KEY,
    LLM_BASE_URL,
    LLM_CONNECT_TIMEOUT_SECONDS,
    LLM_MAX_RETRIES,
    LLM_READ_TIMEOUT_SECONDS,
    LLM_RETRY_BACKOFF_SECONDS,
)


# Change the default model here instead of relying on .env.
DEFAULT_LLM_MODEL = "gpt-5-mini"
DEFAULT_TOKEN_ENCODING = "o200k_base"
RETRYABLE_STATUS_CODES = {408, 409, 429, 500, 502, 503, 504}


class LLMServiceError(Exception):
    pass


def analyze_json_prompt(
    prompt: str,
    context: dict,
    model: str | None = None,
) -> dict:
    if not LLM_API_KEY:
        raise LLMServiceError("LLM_API_KEY is not configured")

    payload = {
        "model": _resolve_model(model),
        "messages": _build_messages(prompt, context),
        "response_format": {"type": "json_object"},
    }

    response = _post_chat_completion(payload)

    try:
        response.raise_for_status()
    except requests.HTTPError as exc:
        detail = response.text or "LLM request failed"
        raise LLMServiceError(detail) from exc

    body = response.json()
    content = (
        body.get("choices", [{}])[0]
        .get("message", {})
        .get("content", "")
        .strip()
    )
    parsed = _parse_json_content(content)

    return {
        "model": body.get("model") or payload["model"],
        "raw_output": content,
        "parsed": parsed,
    }


def estimate_prompt_context_tokens(
    prompt: str,
    context: dict,
    model: str | None = None,
) -> dict:
    prompt_text = prompt or ""
    context_text = json.dumps(context, ensure_ascii=False, separators=(",", ":"))
    resolved_model = _resolve_model(model)

    if tiktoken is not None:
        encoding, method = _get_token_encoding(resolved_model)
        prompt_tokens = len(encoding.encode(prompt_text))
        context_tokens = len(encoding.encode(context_text))
        return {
            "prompt_tokens": prompt_tokens,
            "context_tokens": context_tokens,
            "total_tokens": prompt_tokens + context_tokens,
            "estimation_method": method,
        }

    prompt_tokens = _estimate_text_tokens(prompt_text)
    context_tokens = _estimate_text_tokens(context_text)
    return {
        "prompt_tokens": prompt_tokens,
        "context_tokens": context_tokens,
        "total_tokens": prompt_tokens + context_tokens,
        "estimation_method": "estimated_regex_chunks",
    }


def _resolve_model(model: str | None) -> str:
    normalized_model = model.strip() if isinstance(model, str) else model
    if normalized_model in {"", "string"}:
        return DEFAULT_LLM_MODEL
    return normalized_model or DEFAULT_LLM_MODEL


def _get_token_encoding(model: str):
    try:
        return tiktoken.encoding_for_model(model), "tiktoken_model_encoding"
    except KeyError:
        return tiktoken.get_encoding(DEFAULT_TOKEN_ENCODING), "tiktoken_o200k_base_fallback"


def _build_messages(prompt: str, context: dict) -> list[dict]:
    if not isinstance(context, dict):
        raise LLMServiceError("LLM context must be an object")

    return [
        {
            "role": "system",
            "content": prompt,
        },
        {
            "role": "user",
            "content": json.dumps(context, ensure_ascii=False, separators=(",", ":")),
        },
    ]


def _post_chat_completion(payload: dict) -> requests.Response:
    url = f"{LLM_BASE_URL.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {LLM_API_KEY}",
        "Content-Type": "application/json",
    }
    attempt_count = max(1, int(LLM_MAX_RETRIES) + 1)
    last_error = None
    last_response = None

    for attempt in range(1, attempt_count + 1):
        try:
            response = requests.post(
                url,
                headers=headers,
                json=payload,
                timeout=(LLM_CONNECT_TIMEOUT_SECONDS, LLM_READ_TIMEOUT_SECONDS),
            )
        except (requests.Timeout, requests.ConnectionError) as exc:
            last_error = exc
            if attempt >= attempt_count:
                break
            _sleep_before_retry(attempt)
            continue
        except requests.RequestException as exc:
            raise LLMServiceError("LLM request failed before a response was received") from exc

        if response.status_code in RETRYABLE_STATUS_CODES and attempt < attempt_count:
            last_response = response
            response.close()
            _sleep_before_retry(attempt)
            continue

        return response

    if last_error is not None:
        if isinstance(last_error, requests.Timeout):
            raise LLMServiceError(
                "LLM request timed out while waiting for the provider response. "
                f"Configured read timeout: {LLM_READ_TIMEOUT_SECONDS:g}s."
            ) from last_error
        raise LLMServiceError("LLM connection to provider failed") from last_error

    if last_response is not None:
        return last_response

    raise LLMServiceError("LLM request failed before a response was received")


def _sleep_before_retry(attempt: int) -> None:
    if LLM_RETRY_BACKOFF_SECONDS <= 0:
        return
    time.sleep(LLM_RETRY_BACKOFF_SECONDS * attempt)


def _parse_json_content(content: str) -> dict:
    if not content:
        raise LLMServiceError("LLM returned empty content")

    normalized = content.strip()
    if normalized.startswith("```"):
        lines = normalized.splitlines()
        if len(lines) >= 3:
            normalized = "\n".join(lines[1:-1]).strip()

    try:
        parsed = json.loads(normalized)
    except json.JSONDecodeError as exc:
        raise LLMServiceError(f"LLM returned invalid JSON: {normalized}") from exc

    if not isinstance(parsed, dict):
        raise LLMServiceError("LLM JSON response must be an object")

    return parsed


def _estimate_text_tokens(text: str) -> int:
    if not text:
        return 0

    chunks = re.findall(r"[A-Za-z0-9_]+|[^\w\s]", text, flags=re.UNICODE)
    token_count = 0
    for chunk in chunks:
        if re.fullmatch(r"[A-Za-z0-9_]+", chunk):
            token_count += max(1, len(chunk) // 4)
        else:
            token_count += 1
    return token_count
