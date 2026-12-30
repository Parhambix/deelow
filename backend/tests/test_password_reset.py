"""Exercise the recovery API with a disposable in-memory SQL database.

PostgreSQL locking/concurrency is covered separately by isolated release tests.
"""

from datetime import UTC, date, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from argon2 import PasswordHasher
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.auth.models import User
from app.auth.sessions import CSRF_COOKIE, SESSION_COOKIE, create_session
from app.core.admin_auth import (
    CSRF_COOKIE as ADMIN_CSRF_COOKIE,
)
from app.core.admin_auth import (
    SESSION_COOKIE as ADMIN_SESSION_COOKIE,
)
from app.core.admin_auth import (
    create_session as create_admin_session,
)
from app.core.database import get_session
from app.main import app


class AsyncTestSession:
    """Small adapter using real SQLAlchemy statements, no production connections."""

    def __init__(self, session):
        self.session = session

    async def scalar(self, statement):
        return self.session.scalar(statement)

    async def get(self, model, key):
        return self.session.get(model, key)

    async def commit(self):
        self.session.commit()


@pytest.fixture
def accounts():
    engine = create_engine("sqlite:///:memory:")
    User.__table__.create(engine)
    hasher = PasswordHasher()
    with Session(engine, expire_on_commit=False) as session:
        users = [
            User(
                phone=phone,
                password_hash=hasher.hash("previous-password"),
                role="user",
                birth_date=date(1995, 1, 1),
                adult_confirmed_at=datetime.now(UTC),
                display_name="Test member",
                profile_status="approved",
                is_active=True,
            )
            for phone in ("09120000001", "09120000002")
        ]
        session.add_all(users)
        session.commit()
        first, second = [u.id for u in users]

    async def isolated_session():
        with Session(engine, expire_on_commit=False) as session:
            yield AsyncTestSession(session)

    app.dependency_overrides[get_session] = isolated_session
    try:
        yield engine, first, second
    finally:
        app.dependency_overrides.pop(get_session)
        engine.dispose()


def client_for(*, user_id=None, admin=False):
    cookies = {}
    headers = {}
    if admin:
        token, csrf = create_admin_session()
        cookies = {ADMIN_SESSION_COOKIE: token, ADMIN_CSRF_COOKIE: csrf}
        headers = {"X-CSRF-Token": csrf}
    elif user_id:
        token, csrf = create_session(user_id)
        cookies = {SESSION_COOKIE: token, CSRF_COOKIE: csrf}
        headers = {"X-CSRF-Token": csrf}
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        cookies=cookies,
        headers=headers,
    )


def extract_token(response):
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    url = urlsplit(response.json()["reset_path"])
    assert url.path == "/reset-password" and not url.query
    return parse_qs(url.fragment)["token"][0]


@pytest.mark.asyncio
async def test_admin_only_and_csrf(accounts):
    _, user_id, _ = accounts
    endpoint = f"/api/v1/admin/users/{user_id}/password-reset"
    async with client_for() as guest, client_for(user_id=user_id) as member:
        assert (await guest.post(endpoint)).status_code == 401
        assert (await member.post(endpoint)).status_code == 401
    async with client_for(admin=True) as admin:
        assert (await admin.post(endpoint, headers={"X-CSRF-Token": ""})).status_code == 403
        assert (await admin.post(endpoint)).status_code == 201


@pytest.mark.asyncio
async def test_reset_lifecycle_password_and_session_isolation(accounts):
    engine, user_id, other_id = accounts
    endpoint = f"/api/v1/admin/users/{user_id}/password-reset"
    reset = "/api/v1/auth/reset-password"
    auth_session = "/api/v1/auth/session"
    async with (
        client_for(admin=True) as admin,
        client_for() as guest,
        client_for(user_id=user_id) as previous,
        client_for(user_id=other_id) as other,
    ):
        old_token = extract_token(await admin.post(endpoint))
        token = extract_token(await admin.post(endpoint))
        assert old_token != token
        assert (await previous.get(auth_session)).status_code == 200
        with Session(engine) as db:
            user = db.get(User, user_id)
            assert user.password_reset_token_hash != token
            assert len(user.password_reset_token_hash) == 64
            assert user.session_version == 0
            assert PasswordHasher().verify(user.password_hash, "previous-password")
        assert (
            await guest.post(reset, json={"token": old_token, "password": "new-password"})
        ).status_code == 400
        assert (
            await guest.post(reset, json={"token": token, "password": "short"})
        ).status_code == 400

        response = await guest.post(reset, json={"token": token, "password": "new-password"})
        assert response.status_code == 200 and response.json() == {"reset": True}
        assert response.headers["cache-control"] == "no-store"
        assert (
            await guest.post(reset, json={"token": token, "password": "another-password"})
        ).status_code == 400

        assert (await previous.get(auth_session)).status_code == 401
        assert (await previous.get("/api/v1/events/registrations/me")).status_code == 401
        assert (await previous.get("/api/v1/social/matches")).status_code == 401
        assert (await other.get(auth_session)).status_code == 200

        login = "/api/v1/auth/login"
        assert (
            await guest.post(login, json={"phone": "09120000001", "password": "previous-password"})
        ).status_code == 401
        assert (
            await guest.post(login, json={"phone": "09120000001", "password": "new-password"})
        ).status_code == 200
        assert (await guest.get(auth_session)).status_code == 200

    with Session(engine) as db:
        user = db.get(User, user_id)
        assert user.session_version == 1
        assert user.password_reset_token_hash is None and user.password_reset_expires_at is None
        assert user.display_name == "Test member" and user.profile_status == "approved"
        assert db.scalar(select(User.session_version).where(User.id == other_id)) == 0


@pytest.mark.asyncio
async def test_expired_and_inactive_accounts(accounts):
    engine, user_id, _ = accounts
    endpoint = f"/api/v1/admin/users/{user_id}/password-reset"
    async with client_for(admin=True) as admin, client_for() as guest:
        token = extract_token(await admin.post(endpoint))
        with Session(engine) as db:
            user = db.get(User, user_id)
            user.password_reset_expires_at = datetime.now(UTC) - timedelta(seconds=1)
            db.commit()
        assert (
            await guest.post(
                "/api/v1/auth/reset-password", json={"token": token, "password": "new-password"}
            )
        ).status_code == 400
        token = extract_token(await admin.post(endpoint))
        with Session(engine) as db:
            user = db.get(User, user_id)
            user.is_active = False
            db.commit()
        assert (await admin.post(endpoint)).status_code == 404
        assert (
            await guest.post(
                "/api/v1/auth/reset-password", json={"token": token, "password": "new-password"}
            )
        ).status_code == 400
        with Session(engine) as db:
            assert PasswordHasher().verify(db.get(User, user_id).password_hash, "previous-password")
