import base64
import hashlib
import hmac
import secrets
import time
from uuid import UUID

from fastapi import HTTPException, Request, Response

from app.core.settings import settings

SESSION_COOKIE = "deelow_user_session"
CSRF_COOKIE = "deelow_user_csrf"
SESSION_TTL_SECONDS = 14 * 24 * 60 * 60


def _sign(payload: str) -> str:
    digest = hmac.new(settings.app_secret_key.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def create_session(user_id: UUID) -> tuple[str, str]:
    payload = f"{user_id}.{int(time.time()) + SESSION_TTL_SECONDS}.{secrets.token_urlsafe(18)}"
    token = f"{payload}.{_sign(payload)}"
    return token, secrets.token_urlsafe(24)


def set_session_cookies(
    response: Response, user_id: UUID, *, existing_csrf: str | None = None
) -> None:
    token, new_csrf = create_session(user_id)
    common = {
        "max_age": SESSION_TTL_SECONDS,
        "secure": settings.admin_cookie_secure or settings.app_env == "production",
        "samesite": "lax",
    }
    # Remove the old cookie scope to avoid duplicate tokens on auth routes.
    response.delete_cookie(
        SESSION_COOKIE, path="/api/v1/auth", secure=common["secure"], samesite=common["samesite"]
    )
    response.set_cookie(SESSION_COOKIE, token, httponly=True, path="/api/v1", **common)
    response.set_cookie(CSRF_COOKIE, existing_csrf or new_csrf, httponly=False, path="/", **common)


def verify_session(request: Request, *, require_csrf: bool = False) -> UUID:
    token = request.cookies.get(SESSION_COOKIE, "")
    try:
        user_id, expires, nonce, signature = token.split(".", 3)
        payload = f"{user_id}.{expires}.{nonce}"
        valid = hmac.compare_digest(signature, _sign(payload)) and int(expires) > int(time.time())
        user_uuid = UUID(user_id)
    except (ValueError, TypeError):
        valid = False
        user_uuid = None
    if not valid or user_uuid is None:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if require_csrf:
        cookie = request.cookies.get(CSRF_COOKIE, "")
        header = request.headers.get("X-CSRF-Token", "")
        if not cookie or not hmac.compare_digest(cookie, header):
            raise HTTPException(status_code=403, detail={"code": "csrf_validation_failed"})
    return user_uuid
