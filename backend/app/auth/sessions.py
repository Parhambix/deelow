import base64
import hashlib
import hmac
import secrets
import time
from uuid import UUID

from fastapi import HTTPException, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import User
from app.core.settings import settings

SESSION_COOKIE = "deelow_user_session"
CSRF_COOKIE = "deelow_user_csrf"
SESSION_TTL_SECONDS = 14 * 24 * 60 * 60


def _sign(payload: str) -> str:
    digest = hmac.new(settings.app_secret_key.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def create_session(user_id: UUID, *, session_version: int = 0) -> tuple[str, str]:
    expires = int(time.time()) + SESSION_TTL_SECONDS
    nonce = secrets.token_urlsafe(18)
    # Legacy signed cookies map to version zero, so existing sessions survive
    # the deployment. Only accounts with a completed password reset rotate.
    if session_version == 0:
        payload = f"{user_id}.{expires}.{nonce}"
    else:
        payload = f"{user_id}.{expires}.{session_version}.{nonce}"
    token = f"{payload}.{_sign(payload)}"
    return token, secrets.token_urlsafe(24)


def set_session_cookies(
    response: Response, user_id: UUID, *, existing_csrf: str | None = None, session_version: int = 0
) -> None:
    token, new_csrf = create_session(user_id, session_version=session_version)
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


def _session_claims(request: Request, *, require_csrf: bool = False) -> tuple[UUID, int]:
    token = request.cookies.get(SESSION_COOKIE, "")
    try:
        payload, signature = token.rsplit(".", 1)
        fields = payload.split(".")
        if len(fields) == 3:
            user_id, expires, _nonce = fields
            version = 0
        else:
            user_id, expires, raw_version, _nonce = fields
            version = int(raw_version)
        valid = (
            hmac.compare_digest(signature, _sign(payload))
            and int(expires) > int(time.time())
            and version >= 0
        )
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
    return user_uuid, version


def verify_session(request: Request, *, require_csrf: bool = False) -> UUID:
    """Verify the signature only; authenticated routes must use the DB-backed check."""
    return _session_claims(request, require_csrf=require_csrf)[0]


async def verify_current_session(
    request: Request, session: AsyncSession, *, require_csrf: bool = False
) -> UUID:
    user_id, version = _session_claims(request, require_csrf=require_csrf)
    user = await session.get(User, user_id)
    if user is None or not user.is_active or user.session_version != version:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    # Retain this ORM object for the request so subsequent session.get calls
    # reuse the identity-map entry instead of making another account query.
    request.state.authenticated_user = user
    return user_id
