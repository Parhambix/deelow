import base64
import hashlib
import hmac
import secrets
import time
from uuid import UUID

from fastapi import HTTPException, Request

from app.core.settings import settings

SESSION_COOKIE = "deelow_user_session"
CSRF_COOKIE = "deelow_user_csrf"


def _sign(payload: str) -> str:
    digest = hmac.new(settings.app_secret_key.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def create_session(user_id: UUID) -> tuple[str, str]:
    payload = f"{user_id}.{int(time.time()) + 86_400}.{secrets.token_urlsafe(18)}"
    token = f"{payload}.{_sign(payload)}"
    return token, secrets.token_urlsafe(24)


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
