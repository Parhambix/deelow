from datetime import date
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.social.router import MessageInput, _eligible_pair, _profile_card


class ScalarSession:
    def __init__(self, *values):
        self.values = list(values)
        self.calls = 0

    async def scalar(self, _statement):
        self.calls += 1
        return self.values.pop(0)


def make_user(gender: str = "female", **overrides):
    values = {
        "id": uuid4(),
        "gender": gender,
        "is_active": True,
        "profile_status": "approved",
        "onboarding_completed": True,
        "display_name": "Test user",
        "city": "Tehran",
        "bio": None,
        "role": "user",
        "match_preferences": [],
        "relationship_intents": [],
        "relationship_intent": None,
        "interests": [],
        "languages": [],
    }
    values.update(overrides)
    return SimpleNamespace(**values)


@pytest.mark.asyncio
async def test_eligible_pair_requires_opposite_gender_and_shared_confirmed_event():
    viewer, candidate = make_user("female"), make_user("male")
    session = ScalarSession(None, uuid4())

    assert await _eligible_pair(session, viewer, candidate)
    assert session.calls == 2


@pytest.mark.asyncio
async def test_eligible_pair_rejects_blocked_pair_before_event_lookup():
    viewer, candidate = make_user("female"), make_user("male")
    session = ScalarSession(uuid4())

    assert not await _eligible_pair(session, viewer, candidate)
    assert session.calls == 1


@pytest.mark.asyncio
async def test_eligible_pair_rejects_same_gender_without_database_queries():
    viewer, candidate = make_user("female"), make_user("female")
    session = ScalarSession()

    assert not await _eligible_pair(session, viewer, candidate)
    assert session.calls == 0


@pytest.mark.asyncio
async def test_eligible_pair_rejects_inactive_accounts_without_database_queries():
    viewer, candidate = make_user("female"), make_user("male", is_active=False)
    session = ScalarSession()

    assert not await _eligible_pair(session, viewer, candidate)
    assert session.calls == 0


def test_message_input_trims_body_and_rejects_blank_content():
    assert MessageInput(body="  سلام  ").body == "سلام"
    with pytest.raises(ValidationError):
        MessageInput(body="   ")


def test_social_profile_card_does_not_expose_private_birth_date_or_phone():
    user = make_user("female", display_name="Ava", birth_date=date(2000, 1, 1), phone="09120000000")

    profile = _profile_card(user, None)

    assert profile["age"] >= 18
    assert "birth_date" not in profile
    assert "phone" not in profile
