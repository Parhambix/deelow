"""Release checks. Run only against the isolated restored PostgreSQL copy."""

import asyncio
import os
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from argon2 import PasswordHasher

from app.auth.models import ProfilePhoto, User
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
from app.core.database import SessionFactory, engine
from app.core.settings import settings
from app.events.models import Event, EventRegistration
from app.main import app

pytestmark = pytest.mark.skipif(
    os.environ.get("DEELOW_ISOLATED_DB") != "1"
    or "@127.0.0.1:5432/postgres" not in settings.database_url,
    reason="Requires the isolated restore database",
)


@pytest.fixture
async def people():
    now = datetime.now(UTC)
    suffix = uuid4().hex
    users = [
        User(
            id=uuid4(),
            phone=f"test-{suffix[:10]}-{i}",
            password_hash="unused",
            birth_date=date(1995, 1, 1),
            adult_confirmed_at=now,
            display_name=f"Release check {i}",
            gender=gender,
            profile_status="approved",
            onboarding_completed=True,
            is_active=True,
        )
        for i, gender in enumerate(("female", "male", "male", "male"))
    ]
    events = [
        Event(
            slug=f"release-check-{suffix}-{i}",
            title=f"Release check {suffix}",
            stage="spark",
            status="published",
            starts_at=now + timedelta(days=2),
            price_toman=0,
            payment_required=False,
            female_capacity=2,
            male_capacity=1,
            capacity=3,
            cover_media_key="test.webp",
        )
        for i in range(2)
    ]
    async with SessionFactory() as session:
        session.add_all([*users, *events])
        await session.flush()
        session.add_all(
            EventRegistration(
                event_id=events[0].id,
                user_id=user.id,
                gender=user.gender,
                status="confirmed",
                amount_toman=0,
            )
            for user in users[:2]
        )
        await session.commit()
    yield users, events
    await engine.dispose()


def client_for(user):
    token, csrf = create_session(user.id)
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        cookies={SESSION_COOKIE: token, CSRF_COOKIE: csrf},
        headers={"X-CSRF-Token": csrf},
    )


@pytest.mark.asyncio
async def test_social_permissions_matching_and_block(people):
    users, _ = people
    async with client_for(users[0]) as a, client_for(users[1]) as b:
        base = "/api/v1/social"
        discovered = (await a.get(f"{base}/discover")).json()["items"]
        assert str(users[1].id) in {item["id"] for item in discovered}
        assert str(users[2].id) not in {item["id"] for item in discovered}
        assert (await a.post(f"{base}/likes/{users[2].id}")).status_code == 404
        denied = await a.post(f"{base}/likes/{users[1].id}", headers={"X-CSRF-Token": ""})
        assert denied.status_code == 403
        responses = await asyncio.gather(
            a.post(f"{base}/likes/{users[1].id}"),
            b.post(f"{base}/likes/{users[0].id}"),
        )
        assert all(response.status_code == 200 for response in responses)
        assert sum(response.json()["new_match"] for response in responses) == 1
        match_id = (await a.get(f"{base}/matches")).json()[0]["match_id"]
        assert not (await a.post(f"{base}/likes/{users[1].id}")).json()["new_match"]
        assert (
            await a.post(f"{base}/matches/{match_id}/messages", json={"body": "Hello"})
        ).status_code == 201
        assert len((await b.get(f"{base}/matches/{match_id}/messages")).json()) == 1
        assert (await b.post(f"{base}/blocks/{users[0].id}")).status_code == 200
        assert (await a.get(f"{base}/matches")).json() == []
        assert (
            await a.post(f"{base}/matches/{match_id}/messages", json={"body": "Blocked"})
        ).status_code in {403, 404}
        assert (await a.get(f"{base}/matches/{match_id}/messages")).status_code in {403, 404}


@pytest.mark.asyncio
async def test_registration_capacity_and_notification_read(people):
    users, events = people
    async with client_for(users[2]) as a, client_for(users[3]) as b:
        url = f"/api/v1/events/{events[1].slug}/registrations"
        responses = await asyncio.gather(a.post(url), b.post(url))
        assert all(response.status_code == 200 for response in responses)
        assert sorted(response.json()["status"] for response in responses) == [
            "confirmed",
            "waitlisted",
        ]
        winner = a if responses[0].json()["status"] == "confirmed" else b
        assert (await winner.post(url)).json()["status"] == "confirmed"
        notifications = await winner.get("/api/v1/auth/notifications")
        assert notifications.status_code == 200
        assert (await winner.post("/api/v1/auth/notifications/read-all")).status_code == 200
        assert (await winner.get("/api/v1/auth/notifications")).json()["unread_count"] == 0


@pytest.mark.asyncio
async def test_login_and_admin_access_controls(people):
    users, _ = people
    phone = "09" + f"{uuid4().int % 1_000_000_000:09d}"
    password = "isolated-release-check"
    async with SessionFactory() as session:
        user = await session.get(User, users[0].id)
        user.phone = phone
        user.password_hash = PasswordHasher().hash(password)
        await session.commit()

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        login = await client.post("/api/v1/auth/login", json={"phone": phone, "password": password})
        assert login.status_code == 200
        assert (await client.get("/api/v1/auth/session")).status_code == 200
        assert (await client.get("/api/v1/admin/likes")).status_code == 401
        token, csrf = create_admin_session()
        client.cookies.set(ADMIN_SESSION_COOKIE, token)
        client.cookies.set(ADMIN_CSRF_COOKIE, csrf)
        assert (await client.get("/api/v1/admin/auth/session")).status_code == 200
        response = await client.patch(
            f"/api/v1/admin/users/{users[0].id}/role", json={"role": "admin"}
        )
        assert response.status_code == 403


@pytest.mark.asyncio
async def test_profile_photo_order_preserves_files_and_primary(people):
    users, _ = people
    photos = [
        ProfilePhoto(
            user_id=users[0].id, slot=slot, file_name=f"{uuid4().hex}.webp", status="approved"
        )
        for slot in (1, 2, 6)
    ]
    async with SessionFactory() as session:
        session.add_all(photos)
        await session.commit()

    async with client_for(users[0]) as client:
        endpoint = "/api/v1/auth/profile-photos/reorder"
        assert (await client.post(endpoint, json={"from_slot": 1, "to_slot": 3})).status_code == 409
        swapped = await client.post(endpoint, json={"from_slot": 1, "to_slot": 2})
        assert swapped.status_code == 200
        assert {p["slot"]: p["id"] for p in swapped.json()["photos"]}[1] == str(photos[1].id)
        moved = await client.post(endpoint, json={"from_slot": 6, "to_slot": 3})
        assert moved.status_code == 200
        assert {p["slot"]: p["id"] for p in moved.json()["photos"]}[3] == str(photos[2].id)
        client.headers.pop("X-CSRF-Token")
        assert (await client.post(endpoint, json={"from_slot": 2, "to_slot": 3})).status_code == 403

    async with client_for(users[1]) as client:
        assert (await client.post(endpoint, json={"from_slot": 1, "to_slot": 2})).status_code == 400
    async with SessionFactory() as session:
        user = await session.get(User, users[0].id)
        stored = [await session.get(ProfilePhoto, photo.id) for photo in photos]
        assert user.profile_status == "pending"
        assert [photo.file_name for photo in stored] == [photo.file_name for photo in photos]


@pytest.mark.asyncio
async def test_public_and_admin_event_capacity_counts(people):
    _, events = people
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        for index, event in enumerate(events):
            response = await client.get(f"/api/v1/events/{event.slug}")
            assert response.status_code == 200
            assert response.json()["female_registered"] == (1 if index == 0 else 0)
            assert response.json()["male_registered"] == (1 if index == 0 else 0)
        # Verify the list and the detail return identical occupancy.
        for index, event in enumerate(events):
            response = await client.get(
                "/api/v1/events", params={"search": event.title, "limit": 50}
            )
            assert response.status_code == 200
            listing = {item["slug"]: item for item in response.json()}
            assert listing[event.slug]["female_registered"] == (1 if index == 0 else 0)
            assert listing[event.slug]["male_registered"] == (1 if index == 0 else 0)
        token, csrf = create_admin_session()
        client.cookies.set(ADMIN_SESSION_COOKIE, token)
        client.cookies.set(ADMIN_CSRF_COOKIE, csrf)
        response = await client.get("/api/v1/admin/events")
        assert response.status_code == 200
        listing = {item["slug"]: item for item in response.json()}
        for index, event in enumerate(events):
            assert listing[event.slug]["female_registered"] == (1 if index == 0 else 0)
            assert listing[event.slug]["male_registered"] == (1 if index == 0 else 0)


@pytest.mark.asyncio
async def test_password_reset_token_can_only_be_redeemed_once_concurrently(people):
    users, _ = people
    user = users[0]
    admin_token, csrf = create_admin_session()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        cookies={ADMIN_SESSION_COOKIE: admin_token, ADMIN_CSRF_COOKIE: csrf},
        headers={"X-CSRF-Token": csrf},
    ) as admin:
        issued = await admin.post(f"/api/v1/admin/users/{user.id}/password-reset")
        assert issued.status_code == 201
        token = issued.json()["reset_path"].split("#token=", 1)[1]
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as guest:
        responses = await asyncio.gather(
            *[
                guest.post(
                    "/api/v1/auth/reset-password", json={"token": token, "password": password}
                )
                for password in ("first-password", "second-password")
            ]
        )
    assert sorted(response.status_code for response in responses) == [200, 400]
    async with SessionFactory() as session:
        current = await session.get(User, user.id)
        assert current.session_version == 1 and current.password_reset_token_hash is None
