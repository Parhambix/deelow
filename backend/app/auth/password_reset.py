"""Admin-issued, single-use account recovery. Store only a digest of the token."""

import hashlib
import re
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from argon2 import PasswordHasher
from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import User

RESET_TTL = timedelta(hours=1)
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43}")
hasher = PasswordHasher()


class PasswordResetInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: SecretStr
    password: SecretStr


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _invalid_link() -> HTTPException:
    return HTTPException(status_code=400, detail={"code": "invalid_password_reset"})


async def issue_password_reset(session: AsyncSession, user_id: UUID) -> dict:
    # Serialize issuance and consumption on the same user row. Issuing a new
    # link replaces the old token without changing the existing login/password.
    user = await session.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None or not user.is_active or not user.phone:
        raise HTTPException(status_code=404, detail={"code": "user_not_found"})
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(UTC) + RESET_TTL
    user.password_reset_token_hash = _digest(token)
    user.password_reset_expires_at = expires_at
    await session.commit()
    # The URL fragment is not sent to web servers or included in referrers.
    return {"reset_path": f"/reset-password#token={token}", "expires_at": expires_at}


async def consume_password_reset(session: AsyncSession, payload: PasswordResetInput) -> None:
    token = payload.token.get_secret_value()
    password = payload.password.get_secret_value()
    if not TOKEN_RE.fullmatch(token):
        raise _invalid_link()
    if not 8 <= len(password) <= 128:
        raise HTTPException(status_code=400, detail={"code": "invalid_new_password"})
    user = await session.scalar(
        select(User).where(User.password_reset_token_hash == _digest(token)).with_for_update()
    )
    if user is None or not user.is_active or not user.phone:
        raise _invalid_link()
    expiry = user.password_reset_expires_at
    if expiry is None or (
        expiry.replace(tzinfo=UTC) if expiry.tzinfo is None else expiry
    ) <= datetime.now(UTC):
        raise _invalid_link()
    # No account data besides password/reset state and session version changes.
    user.password_hash = await run_in_threadpool(hasher.hash, password)
    user.password_reset_token_hash = None
    user.password_reset_expires_at = None
    user.session_version += 1
    await session.commit()
