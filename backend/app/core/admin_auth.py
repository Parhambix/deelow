import base64
import hashlib
import hmac
import secrets
import time

from fastapi import HTTPException, Request

from app.core.settings import settings

SESSION_COOKIE = "deelow_admin_session"
CSRF_COOKIE = "deelow_admin_csrf"


def _signature(payload: str) -> str:
    digest = hmac.new(settings.app_secret_key.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def create_session() -> tuple[str, str]:
    expires = int(time.time()) + settings.admin_session_ttl_seconds
    nonce = secrets.token_urlsafe(18)
    payload = f"{expires}.{nonce}"
    token = f"{payload}.{_signature(payload)}"
    return token, secrets.token_urlsafe(24)


def verify_session(request: Request, *, require_csrf: bool = False) -> None:
    token = request.cookies.get(SESSION_COOKIE, "")
    try:
        expires, nonce, signature = token.split(".", 2)
        payload = f"{expires}.{nonce}"
        valid = hmac.compare_digest(signature, _signature(payload)) and int(expires) > int(
            time.time()
        )
    except (ValueError, TypeError):
        valid = False
    if not valid:
        raise HTTPException(status_code=401, detail={"code": "admin_auth_required"})
    if require_csrf:
        cookie_token = request.cookies.get(CSRF_COOKIE, "")
        header_token = request.headers.get("X-CSRF-Token", "")
        if not cookie_token or not hmac.compare_digest(cookie_token, header_token):
            raise HTTPException(status_code=403, detail={"code": "csrf_validation_failed"})
