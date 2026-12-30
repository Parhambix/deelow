from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import and_, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import ProfilePhoto, User, UserNotification
from app.auth.sessions import verify_current_session
from app.core.database import get_session
from app.events.models import EventRegistration
from app.social.models import Block, Like, Match, Message

router = APIRouter(prefix="/social", tags=["social"])


class MessageInput(BaseModel):
    body: str = Field(min_length=1, max_length=2000)

    @field_validator("body")
    @classmethod
    def nonblank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("message must not be blank")
        return value


async def _me(request: Request, session: AsyncSession, csrf: bool = False) -> UUID:
    return await verify_current_session(request, session, require_csrf=csrf)


async def _lock_pair_users(
    session: AsyncSession, first_id: UUID, second_id: UUID
) -> dict[UUID, User]:
    users = (
        await session.scalars(
            select(User)
            .where(User.id.in_([first_id, second_id]))
            .order_by(User.id)
            .with_for_update()
        )
    ).all()
    return {user.id: user for user in users}


async def _eligible_pair(session: AsyncSession, actor: User, target: User) -> bool:
    if (
        actor.id == target.id
        or actor.gender not in {"female", "male"}
        or target.gender not in {"female", "male"}
        or actor.gender == target.gender
        or not actor.is_active
        or not target.is_active
        or actor.profile_status != "approved"
        or target.profile_status != "approved"
        or not actor.onboarding_completed
        or not target.onboarding_completed
    ):
        return False
    blocked = await session.scalar(
        select(Block.id)
        .where(
            or_(
                and_(Block.blocker_id == actor.id, Block.blocked_id == target.id),
                and_(Block.blocker_id == target.id, Block.blocked_id == actor.id),
            )
        )
        .limit(1)
    )
    if blocked:
        return False
    shared_event = await session.scalar(
        select(EventRegistration.id)
        .where(
            EventRegistration.user_id == actor.id,
            EventRegistration.gender == actor.gender,
            EventRegistration.status == "confirmed",
            EventRegistration.event_id.in_(
                select(EventRegistration.event_id).where(
                    EventRegistration.user_id == target.id,
                    EventRegistration.gender == target.gender,
                    EventRegistration.status == "confirmed",
                )
            ),
        )
        .limit(1)
    )
    return shared_event is not None


def _profile_card(user: User, photo: ProfilePhoto | None) -> dict[str, object]:
    today = datetime.now(UTC).date()
    age = (
        today.year
        - user.birth_date.year
        - ((today.month, today.day) < (user.birth_date.month, user.birth_date.day))
    )
    photo_url = f"/api/v1/auth/profiles/{user.id}/photos/{photo.id}/image" if photo else None
    return {
        "id": str(user.id),
        "display_name": user.display_name,
        "age": age,
        "city": user.city,
        "bio": user.bio,
        "gender": user.gender,
        "role": user.role,
        "match_preferences": user.match_preferences or [],
        "relationship_intents": user.relationship_intents
        or ([user.relationship_intent] if user.relationship_intent else []),
        "interests": user.interests or [],
        "languages": user.languages or [],
        "photo_url": photo_url,
        "photos": (
            [{"id": str(photo.id), "slot": photo.slot, "image_url": photo_url, "url": photo_url}]
            if photo
            else []
        ),
    }


@router.get("/discover")
async def discover_participants(request: Request, session: AsyncSession = Depends(get_session)):
    user_id = await _me(request, session)
    viewer = await session.get(User, user_id)
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if viewer.profile_status != "approved" or not viewer.onboarding_completed:
        raise HTTPException(status_code=403, detail={"code": "profile_approval_required"})
    if viewer.gender not in {"female", "male"}:
        raise HTTPException(status_code=403, detail={"code": "gender_required"})
    confirmed_events = select(EventRegistration.event_id).where(
        EventRegistration.user_id == viewer.id,
        EventRegistration.gender == viewer.gender,
        EventRegistration.status == "confirmed",
    )
    candidates = (
        await session.scalars(
            select(User)
            .where(
                User.id != viewer.id,
                User.gender != viewer.gender,
                User.gender.in_(["female", "male"]),
                User.is_active.is_(True),
                User.profile_status == "approved",
                User.onboarding_completed.is_(True),
                select(EventRegistration.id)
                .where(
                    EventRegistration.user_id == User.id,
                    EventRegistration.gender == User.gender,
                    EventRegistration.status == "confirmed",
                    EventRegistration.event_id.in_(confirmed_events),
                )
                .exists(),
                ~select(Block.id)
                .where(
                    or_(
                        and_(Block.blocker_id == viewer.id, Block.blocked_id == User.id),
                        and_(Block.blocker_id == User.id, Block.blocked_id == viewer.id),
                    )
                )
                .exists(),
            )
            .order_by(User.created_at.desc())
            .limit(100)
        )
    ).all()
    liked_ids = set(
        (await session.scalars(select(Like.target_id).where(Like.actor_id == viewer.id))).all()
    )
    items = []
    for candidate in candidates:
        photo = await session.scalar(
            select(ProfilePhoto)
            .where(ProfilePhoto.user_id == candidate.id, ProfilePhoto.status == "approved")
            .order_by(ProfilePhoto.slot)
            .limit(1)
        )
        items.append({**_profile_card(candidate, photo), "liked": candidate.id in liked_ids})
    return {"items": items}


@router.post("/likes/{target_id}")
async def create_like(
    target_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    actor_id = await _me(request, session, csrf=True)
    if actor_id == target_id:
        raise HTTPException(status_code=422, detail={"code": "cannot_like_self"})
    # Stable lock ordering serializes reciprocal likes.
    locked_users = (
        await session.scalars(
            select(User)
            .where(User.id.in_([actor_id, target_id]))
            .order_by(User.id)
            .with_for_update()
        )
    ).all()
    users = {user.id: user for user in locked_users}
    actor, target = users.get(actor_id), users.get(target_id)
    if actor is None or target is None or not await _eligible_pair(session, actor, target):
        raise HTTPException(status_code=404, detail={"code": "profile_unavailable"})

    inserted_like_id = await session.scalar(
        insert(Like)
        .values(actor_id=actor.id, target_id=target.id)
        .on_conflict_do_nothing(index_elements=["actor_id", "target_id"])
        .returning(Like.id)
    )
    is_new_like = inserted_like_id is not None
    reciprocal = await session.scalar(
        select(Like.id).where(Like.actor_id == target.id, Like.target_id == actor.id)
    )
    match_id = None
    is_new_match = False
    if reciprocal:
        first, second = sorted((actor.id, target.id), key=str)
        match = await session.scalar(
            select(Match)
            .where(Match.user_one_id == first, Match.user_two_id == second)
            .with_for_update()
        )
        if match is None:
            inserted_match_id = await session.scalar(
                insert(Match)
                .values(user_one_id=first, user_two_id=second)
                .on_conflict_do_nothing(index_elements=["user_one_id", "user_two_id"])
                .returning(Match.id)
            )
            is_new_match = inserted_match_id is not None
            match = await session.scalar(
                select(Match)
                .where(Match.user_one_id == first, Match.user_two_id == second)
                .with_for_update()
            )
        # An ended match is permanent for this pair; old mutual likes cannot revive it.
        match_id = str(match.id) if match and match.ended_at is None else None
        if is_new_match:
            session.add_all(
                [
                    UserNotification(user_id=actor.id, message="شما با یک نفر مچ شدید."),
                    UserNotification(user_id=target.id, message="شما با یک نفر مچ شدید."),
                ]
            )
    elif is_new_like:
        session.add(UserNotification(user_id=target.id, message="یک لایک جدید داری."))
    await session.commit()
    return {
        "liked": True,
        "matched": bool(match_id),
        "new_match": is_new_match,
        "match_id": match_id,
    }


@router.post("/blocks/{target_id}")
async def block_user(
    target_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = await _me(request, session, csrf=True)
    if user_id == target_id:
        raise HTTPException(status_code=422, detail={"code": "cannot_block_self"})
    users = await _lock_pair_users(session, user_id, target_id)
    actor, target = users.get(user_id), users.get(target_id)
    if actor is None or not actor.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if target is None or not target.is_active:
        raise HTTPException(status_code=404, detail={"code": "profile_unavailable"})
    await session.execute(
        insert(Block)
        .values(blocker_id=user_id, blocked_id=target_id)
        .on_conflict_do_nothing(index_elements=["blocker_id", "blocked_id"])
    )
    await session.commit()
    return {"blocked": True}


@router.get("/matches")
async def list_my_matches(request: Request, session: AsyncSession = Depends(get_session)):
    user_id = await _me(request, session)
    viewer = await session.get(User, user_id)
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    rows = (
        await session.scalars(
            select(Match)
            .where(
                or_(Match.user_one_id == user_id, Match.user_two_id == user_id),
                Match.ended_at.is_(None),
            )
            .order_by(Match.created_at.desc())
        )
    ).all()
    output = []
    for match in rows:
        peer_id = match.user_two_id if match.user_one_id == user_id else match.user_one_id
        peer = await session.get(User, peer_id)
        if peer is None or not await _eligible_pair(session, viewer, peer):
            continue
        photo = await session.scalar(
            select(ProfilePhoto)
            .where(ProfilePhoto.user_id == peer.id, ProfilePhoto.status == "approved")
            .order_by(ProfilePhoto.slot)
            .limit(1)
        )
        output.append(
            {
                **_profile_card(peer, photo),
                "match_id": str(match.id),
                "created_at": match.created_at,
            }
        )
    return output


async def _authorized_match(
    match_id: UUID, user_id: UUID, session: AsyncSession
) -> tuple[Match, User]:
    initial = await session.scalar(
        select(Match).where(
            Match.id == match_id,
            or_(Match.user_one_id == user_id, Match.user_two_id == user_id),
        )
    )
    if initial is None or initial.ended_at is not None:
        raise HTTPException(status_code=404, detail={"code": "match_not_found"})
    peer_id = initial.user_two_id if initial.user_one_id == user_id else initial.user_one_id
    users = await _lock_pair_users(session, user_id, peer_id)
    match = await session.scalar(
        select(Match)
        .where(
            Match.id == match_id,
            Match.user_one_id.in_([user_id, peer_id]),
            Match.user_two_id.in_([user_id, peer_id]),
            Match.ended_at.is_(None),
        )
        .with_for_update()
    )
    if match is None:
        raise HTTPException(status_code=404, detail={"code": "match_not_found"})
    viewer, peer = users.get(user_id), users.get(peer_id)
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if peer is None or not await _eligible_pair(session, viewer, peer):
        raise HTTPException(status_code=403, detail={"code": "conversation_unavailable"})
    return match, peer


@router.delete("/matches/{match_id}")
async def unmatch(match_id: UUID, request: Request, session: AsyncSession = Depends(get_session)):
    user_id = await _me(request, session, csrf=True)
    initial = await session.scalar(
        select(Match).where(
            Match.id == match_id,
            or_(Match.user_one_id == user_id, Match.user_two_id == user_id),
        )
    )
    if initial is None:
        raise HTTPException(status_code=404, detail={"code": "match_not_found"})
    peer_id = initial.user_two_id if initial.user_one_id == user_id else initial.user_one_id
    users = await _lock_pair_users(session, user_id, peer_id)
    actor = users.get(user_id)
    if actor is None or not actor.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    match = await session.scalar(
        select(Match)
        .where(
            Match.id == match_id,
            or_(Match.user_one_id == user_id, Match.user_two_id == user_id),
        )
        .with_for_update()
    )
    if match is None:
        raise HTTPException(status_code=404, detail={"code": "match_not_found"})
    if match.ended_at is None:
        match.ended_at = datetime.now(UTC)
        match.ended_by_id = user_id
    await session.commit()
    return {"unmatched": True}


@router.get("/matches/{match_id}/messages")
async def get_messages(
    match_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = await _me(request, session)
    await _authorized_match(match_id, user_id, session)
    rows = (
        await session.scalars(
            select(Message)
            .where(Message.match_id == match_id)
            .order_by(Message.created_at.desc(), Message.id.desc())
            .limit(500)
        )
    ).all()
    return [
        {
            "id": str(row.id),
            "sender_id": str(row.sender_id),
            "body": row.body,
            "created_at": row.created_at,
        }
        for row in reversed(rows)
    ]


@router.post("/matches/{match_id}/messages", status_code=201)
async def send_message(
    match_id: UUID,
    payload: MessageInput,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    user_id = await _me(request, session, csrf=True)
    match, peer = await _authorized_match(match_id, user_id, session)
    message = Message(match_id=match.id, sender_id=user_id, body=payload.body)
    session.add(message)
    session.add(UserNotification(user_id=peer.id, message="یک پیام جدید داری."))
    await session.commit()
    await session.refresh(message)
    return {
        "id": str(message.id),
        "sender_id": str(user_id),
        "body": message.body,
        "created_at": message.created_at,
    }


@router.get("/likes")
async def list_my_likes(
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    user_id = await _me(request, session)
    viewer = await session.get(User, user_id)

    if viewer is None or not viewer.is_active:
        raise HTTPException(
            status_code=401,
            detail={"code": "auth_required"},
        )

    if viewer.profile_status != "approved" or not viewer.onboarding_completed:
        raise HTTPException(
            status_code=403,
            detail={"code": "profile_approval_required"},
        )

    rows = (
        await session.scalars(
            select(Like)
            .where(
                or_(
                    Like.actor_id == user_id,
                    Like.target_id == user_id,
                )
            )
            .order_by(Like.created_at.desc())
        )
    ).all()

    outgoing_ids = {row.target_id for row in rows if row.actor_id == user_id}

    received = []
    sent = []

    for row in rows:
        outgoing = row.actor_id == user_id
        peer_id = row.target_id if outgoing else row.actor_id
        peer = await session.get(User, peer_id)

        if peer is None or not await _eligible_pair(session, viewer, peer):
            continue

        photo = await session.scalar(
            select(ProfilePhoto)
            .where(
                ProfilePhoto.user_id == peer.id,
                ProfilePhoto.status == "approved",
            )
            .order_by(ProfilePhoto.slot)
            .limit(1)
        )

        item = {
            **_profile_card(peer, photo),
            "liked": peer.id in outgoing_ids,
            "created_at": row.created_at,
        }

        if outgoing:
            sent.append(item)
        else:
            received.append(item)

    return {"received": received, "sent": sent}
