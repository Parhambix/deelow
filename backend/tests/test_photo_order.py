from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.auth import router


class PhotoSession:
    def __init__(self):
        self.user = SimpleNamespace(
            is_active=True, profile_status="approved", profile_review_reason=None
        )
        self.photos = [
            SimpleNamespace(id=uuid4(), slot=slot, status="approved", review_reason=None)
            for slot in (1, 2, 6)
        ]
        self.committed = False

    async def scalar(self, _statement):
        return self.user

    async def scalars(self, _statement):
        return SimpleNamespace(all=lambda: self.photos)

    def check_unique(self):
        slots = [photo.slot for photo in self.photos]
        assert len(slots) == len(set(slots))

    async def flush(self):
        self.check_unique()

    async def commit(self):
        self.check_unique()
        self.committed = True


@pytest.mark.asyncio
async def test_swap_and_move_keep_photo_ids_and_require_review(monkeypatch):
    monkeypatch.setattr(router, "_user_id", AsyncMock(return_value=uuid4()))
    session = PhotoSession()
    original_ids = [photo.id for photo in session.photos]
    result = await router.reorder_profile_photos(
        router.PhotoReorderInput(from_slot=1, to_slot=2), None, session
    )
    assert {photo["slot"]: photo["id"] for photo in result["photos"]}[1] == str(original_ids[1])
    assert session.user.profile_status == "pending"
    assert session.committed

    result = await router.reorder_profile_photos(
        router.PhotoReorderInput(from_slot=6, to_slot=3), None, session
    )
    assert {photo["slot"]: photo["id"] for photo in result["photos"]}[3] == str(original_ids[2])


@pytest.mark.asyncio
async def test_primary_cannot_move_to_empty_slot(monkeypatch):
    monkeypatch.setattr(router, "_user_id", AsyncMock(return_value=uuid4()))
    session = PhotoSession()
    with pytest.raises(HTTPException) as error:
        await router.reorder_profile_photos(
            router.PhotoReorderInput(from_slot=1, to_slot=3), None, session
        )
    assert error.value.status_code == 409
    assert not session.committed
