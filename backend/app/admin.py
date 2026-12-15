import hashlib
import secrets
import string
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.auth.models import Invitation, ProfilePhoto, User, UserNotification
from app.auth.router import hasher, normalize_phone
from app.core.admin_auth import CSRF_COOKIE, SESSION_COOKIE, create_session, verify_session
from app.core.database import get_session
from app.core.settings import settings
from app.events.models import Event, EventRegistration
from app.events.receipts import RECEIPT_TYPES
from app.social.models import Like, Match

router = APIRouter(prefix="/admin", tags=["admin"])
password_hasher = PasswordHasher()
STATUSES = {"draft", "published", "registration_closed", "ongoing", "completed", "cancelled"}


class LoginInput(BaseModel):
    password: str = Field(min_length=1, max_length=256)


class EventInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: str = Field(min_length=2, max_length=120, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    title: str = Field(min_length=2, max_length=180)
    stage: str = Field(min_length=1, max_length=32)
    description: str = Field(default="", max_length=10_000)
    status: str = "draft"
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    registration_deadline: datetime | None = None
    price_toman: int | None = Field(default=None, ge=0)
    payment_required: bool = True
    capacity: int | None = Field(default=None, ge=1)
    female_capacity: int | None = Field(default=None, ge=0)
    male_capacity: int | None = Field(default=None, ge=0)
    bank_name: str | None = Field(default=None, max_length=100)
    card_number: str | None = Field(default=None, max_length=32)
    card_holder: str | None = Field(default=None, max_length=120)
    cover_media_key: str = Field(min_length=1, max_length=500)
    location_visibility: str = "attendees"

    @field_validator("cover_media_key")
    @classmethod
    def validate_cover_key(cls, value: str) -> str:
        if value.startswith("/media/events/") and value.endswith(".webp"):
            return value
        if value.startswith("https://images.unsplash.com/") and "fm=webp" in value:
            return value
        raise ValueError("cover image must be an uploaded WebP or approved Unsplash WebP")

    @model_validator(mode="after")
    def validate_values(self):
        if self.status not in STATUSES:
            raise ValueError("unsupported event status")
        if self.ends_at and self.starts_at and self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be after starts_at")
        if (self.female_capacity is None) != (self.male_capacity is None):
            raise ValueError("both gender capacities must be configured together")
        if self.female_capacity is not None and self.male_capacity is not None:
            self.capacity = self.female_capacity + self.male_capacity
            if self.capacity < 1:
                raise ValueError("event capacity must be positive")
        if self.status == "published" and (
            self.starts_at is None or self.price_toman is None or self.capacity is None
        ):
            raise ValueError("published events require a start time, price, and capacity")
        if self.status == "published" and (
            self.female_capacity is None or self.male_capacity is None
        ):
            raise ValueError("published events require female and male capacities")
        if (
            self.status == "published"
            and self.payment_required
            and self.price_toman
            and not all((self.bank_name, self.card_number, self.card_holder))
        ):
            raise ValueError("paid published events require card transfer details")
        return self


class AdminEvent(EventInput):
    id: int
    created_at: datetime
    published_at: datetime | None
    female_registered: int = 0
    male_registered: int = 0
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class EventParticipantInput(BaseModel):
    user_id: UUID


def _registration_payload(registration: EventRegistration, user: User):
    return {
        "id": str(registration.id),
        "user_id": str(user.id),
        "display_name": user.display_name,
        "phone": user.phone,
        "city": user.city,
        "gender": registration.gender,
        "status": registration.status,
        "amount_toman": registration.amount_toman,
        "payment_reference": registration.payment_reference,
        "reserved_until": registration.reserved_until,
        "receipt_available": registration.receipt_file_name is not None,
        "admin_added": registration.admin_added,
        "created_at": registration.created_at,
    }


def require_admin(request: Request) -> None:
    verify_session(request)


def require_admin_csrf(request: Request) -> None:
    verify_session(request, require_csrf=True)


@router.post("/auth/login")
async def login(payload: LoginInput, response: Response):
    if not settings.admin_password_hash:
        raise HTTPException(status_code=503, detail={"code": "admin_password_not_configured"})
    try:
        valid = password_hasher.verify(settings.admin_password_hash, payload.password)
    except (VerifyMismatchError, InvalidHashError):
        valid = False
    if not valid:
        raise HTTPException(status_code=401, detail={"code": "invalid_credentials"})
    session, csrf = create_session()
    common = {
        "max_age": settings.admin_session_ttl_seconds,
        "secure": settings.admin_cookie_secure or settings.app_env == "production",
        "samesite": "strict",
        "path": "/api/v1/admin",
    }
    response.set_cookie(SESSION_COOKIE, session, httponly=True, **common)
    response.set_cookie(CSRF_COOKIE, csrf, httponly=False, **{**common, "path": "/"})
    return {"authenticated": True, "csrf_token": csrf}


@router.get("/auth/session")
async def session_status(_: None = Depends(require_admin)):
    return {"authenticated": True}


@router.post("/auth/logout")
async def logout(response: Response, _: None = Depends(require_admin_csrf)):
    response.delete_cookie(SESSION_COOKIE, path="/api/v1/admin")
    response.delete_cookie(CSRF_COOKIE, path="/")
    return {"authenticated": False}


@router.get("/events", response_model=list[AdminEvent])
async def list_admin_events(
    _: None = Depends(require_admin), session: AsyncSession = Depends(get_session)
):
    events = (
        await session.scalars(select(Event).order_by(Event.created_at.desc(), Event.id.desc()))
    ).all()
    now = datetime.now(UTC)
    response = []
    for event in events:
        counts = (
            await session.execute(
                select(EventRegistration.gender, func.count(EventRegistration.id))
                .where(
                    EventRegistration.event_id == event.id,
                    EventRegistration.status.in_(["confirmed", "payment_submitted"])
                    | and_(
                        EventRegistration.status == "awaiting_payment",
                        EventRegistration.reserved_until > now,
                    ),
                )
                .group_by(EventRegistration.gender)
            )
        ).all()
        grouped = {gender: count for gender, count in counts}
        row = AdminEvent.model_validate(event).model_dump()
        row.update(
            female_registered=grouped.get("female", 0), male_registered=grouped.get("male", 0)
        )
        response.append(row)
    return response


@router.post("/events", response_model=AdminEvent, status_code=201)
async def create_event(
    payload: EventInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    existing = await session.scalar(select(Event.id).where(Event.slug == payload.slug))
    if existing is not None:
        raise HTTPException(status_code=409, detail={"code": "event_slug_conflict"})
    values = payload.model_dump()
    values["published_at"] = datetime.now(UTC) if payload.status == "published" else None
    event = Event(**values)
    session.add(event)
    await session.commit()
    await session.refresh(event)
    return event


@router.post("/media/event-cover")
async def upload_event_cover(
    file: UploadFile = File(...),
    _: None = Depends(require_admin_csrf),
):
    if file.content_type != "image/webp":
        raise HTTPException(status_code=415, detail={"code": "event_cover_must_be_webp"})
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail={"code": "event_cover_too_large"})
    if len(data) < 16 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise HTTPException(status_code=415, detail={"code": "invalid_webp_image"})
    directory = Path(settings.uploads_directory) / "events"
    directory.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}.webp"
    (directory / filename).write_bytes(data)
    return {"key": f"/media/events/{filename}"}


class InvitationInput(BaseModel):
    expires_in_days: int = Field(default=30, ge=1, le=365)


@router.post("/invitations", status_code=201)
async def create_invitation(
    payload: InvitationInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    while True:
        code = "".join(secrets.choice(string.ascii_uppercase) for _ in range(5))
        digest = hashlib.sha256(code.encode()).hexdigest()
        if (
            await session.scalar(select(Invitation.id).where(Invitation.code_hash == digest))
            is None
        ):
            break
    expires_at = datetime.now(UTC).replace(microsecond=0) + timedelta(days=payload.expires_in_days)
    invitation = Invitation(code_hash=digest, expires_at=expires_at)
    session.add(invitation)
    await session.commit()
    return {"code": code, "expires_at": expires_at}


@router.get("/invitations")
async def list_invitations(
    _: None = Depends(require_admin), session: AsyncSession = Depends(get_session)
):
    rows = await session.execute(select(Invitation).order_by(Invitation.created_at.desc()))
    return [
        {
            "id": str(row.id),
            "created_at": row.created_at,
            "expires_at": row.expires_at,
            "redeemed_count": row.redeemed_count,
            "max_redemptions": row.max_redemptions,
            "is_active": row.is_active,
        }
        for row in rows.scalars()
    ]


REVIEW_REASONS = {
    "incomplete": "اطلاعات پروفایل کامل نیست.",
    "photo_quality": "کیفیت یا وضوح عکس کافی نیست.",
    "not_personal": "عکس باید تصویر خودت باشد.",
    "inappropriate": "محتوا با قوانین جامعه سازگار نیست.",
    "misleading": "اطلاعات پروفایل نیاز به اصلاح دارد.",
}


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    phone: str
    password: str = Field(min_length=8, max_length=128)
    date_of_birth: date
    display_name: str = Field(min_length=2, max_length=80)
    city: str = Field(min_length=2, max_length=80)
    bio: str = Field(default="", max_length=500)

    @field_validator("phone")
    @classmethod
    def phone_value(cls, value: str) -> str:
        return normalize_phone(value)


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    phone: str | None = Field(default=None, min_length=10, max_length=20)
    display_name: str | None = Field(default=None, min_length=2, max_length=80)
    city: str | None = Field(default=None, min_length=2, max_length=80)
    bio: str | None = Field(default=None, max_length=500)

    @field_validator("phone")
    @classmethod
    def phone_value(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value else value


class UserRoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: str = Field(pattern="^(admin|user)$")


class ReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str = Field(pattern="^(approved|rejected)$")
    reason_code: str | None = None
    reason_text: str | None = Field(default=None, max_length=400)


def _review_reason(payload: ReviewInput) -> str | None:
    if payload.status == "approved":
        return None
    reason = (payload.reason_text or "").strip()
    if reason:
        return reason
    if payload.reason_code not in REVIEW_REASONS:
        raise HTTPException(status_code=422, detail={"code": "review_reason_required"})
    return REVIEW_REASONS[payload.reason_code]


def _admin_user_payload(user: User, photos: list[ProfilePhoto] | None = None):
    has_photo = bool(photos)
    completed = [
        (bool(user.display_name), 15),
        (bool(user.bio and len(user.bio.strip()) >= 20), 15),
        (has_photo, 20),
        (bool(user.city), 10),
        (bool(user.gender), 10),
        (bool(user.match_preferences), 10),
        (bool(user.relationship_intent), 10),
        (bool(user.interests), 5),
        (bool(user.languages), 5),
    ]
    value = {
        "id": str(user.id),
        "phone": user.phone,
        "display_name": user.display_name,
        "city": user.city,
        "bio": user.bio,
        "role": user.role,
        "profile_status": user.profile_status,
        "profile_review_reason": user.profile_review_reason,
        "onboarding_completed": user.onboarding_completed,
        "onboarding_step": user.onboarding_step,
        "profile_submitted": user.profile_submitted_at is not None,
        "profile_completion": sum(weight for complete, weight in completed if complete),
        "gender": user.gender,
        "interests": user.interests or [],
        "relationship_intent": user.relationship_intent,
        "is_active": user.is_active,
        "created_at": user.created_at,
    }
    if photos is not None:
        value["photos"] = [
            {
                "id": str(p.id),
                "slot": p.slot,
                "status": p.status,
                "review_reason": p.review_reason,
                "image_url": f"/api/v1/admin/users/{user.id}/photos/{p.id}/image",
            }
            for p in photos
        ]
    return value


@router.get("/users")
async def list_users(
    search: str | None = None,
    status: str | None = None,
    city: str | None = None,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    statement = select(User).order_by(User.created_at.desc())
    if search:
        query = f"%{search.strip()}%"
        statement = statement.where(
            or_(User.display_name.ilike(query), User.phone.ilike(query), User.city.ilike(query))
        )
    if status in {"pending", "approved", "rejected"}:
        statement = statement.where(User.profile_status == status)
    if city:
        statement = statement.where(User.city.ilike(f"%{city.strip()}%"))
    users = (await session.scalars(statement.limit(500))).all()
    result = []
    for user in users:
        photos = (
            await session.scalars(
                select(ProfilePhoto)
                .where(ProfilePhoto.user_id == user.id)
                .order_by(ProfilePhoto.slot)
            )
        ).all()
        result.append(_admin_user_payload(user, photos))
    return result


@router.get("/likes")
async def list_likes(
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    actor = aliased(User)
    target = aliased(User)
    statement = (
        select(Like, actor, target)
        .join(actor, actor.id == Like.actor_id)
        .join(target, target.id == Like.target_id)
    )
    count_statement = (
        select(func.count(Like.id))
        .select_from(Like)
        .join(actor, actor.id == Like.actor_id)
        .join(target, target.id == Like.target_id)
    )
    if search and search.strip():
        term = f"%{search.strip()}%"
        predicate = or_(
            actor.display_name.ilike(term),
            actor.phone.ilike(term),
            target.display_name.ilike(term),
            target.phone.ilike(term),
        )
        statement = statement.where(predicate)
        count_statement = count_statement.where(predicate)
    total = await session.scalar(count_statement) or 0
    rows = (
        await session.execute(
            statement.order_by(Like.created_at.desc())
            .offset(max(offset, 0))
            .limit(min(max(limit, 1), 100))
        )
    ).all()
    return {
        "total": total,
        "items": [
            {
                "id": str(item.id),
                "actor_id": str(actor_user.id),
                "actor_name": actor_user.display_name,
                "actor_role": actor_user.role,
                "actor_phone": actor_user.phone,
                "target_id": str(target_user.id),
                "target_name": target_user.display_name,
                "target_role": target_user.role,
                "target_phone": target_user.phone,
                "created_at": item.created_at,
            }
            for item, actor_user, target_user in rows
        ],
    }


@router.get("/matches")
async def list_matches(
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    first = aliased(User)
    second = aliased(User)
    statement = (
        select(Match, first, second)
        .join(first, first.id == Match.user_one_id)
        .join(second, second.id == Match.user_two_id)
    )
    count_statement = (
        select(func.count(Match.id))
        .select_from(Match)
        .join(first, first.id == Match.user_one_id)
        .join(second, second.id == Match.user_two_id)
    )
    if search and search.strip():
        term = f"%{search.strip()}%"
        predicate = or_(
            first.display_name.ilike(term),
            first.phone.ilike(term),
            second.display_name.ilike(term),
            second.phone.ilike(term),
        )
        statement = statement.where(predicate)
        count_statement = count_statement.where(predicate)
    total = await session.scalar(count_statement) or 0
    rows = (
        await session.execute(
            statement.order_by(Match.created_at.desc())
            .offset(max(offset, 0))
            .limit(min(max(limit, 1), 100))
        )
    ).all()
    return {
        "total": total,
        "items": [
            {
                "id": str(item.id),
                "first_id": str(first_user.id),
                "first_name": first_user.display_name,
                "first_role": first_user.role,
                "first_phone": first_user.phone,
                "second_id": str(second_user.id),
                "second_name": second_user.display_name,
                "second_role": second_user.role,
                "second_phone": second_user.phone,
                "created_at": item.created_at,
            }
            for item, first_user, second_user in rows
        ],
    }


@router.post("/users", status_code=201)
async def create_user(
    payload: UserCreate,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    if payload.date_of_birth > date.today().replace(year=date.today().year - 18):
        raise HTTPException(status_code=400, detail={"code": "adult_only"})
    if await session.scalar(select(User.id).where(User.phone == payload.phone)):
        raise HTTPException(status_code=409, detail={"code": "phone_already_registered"})
    user = User(
        phone=payload.phone,
        password_hash=hasher.hash(payload.password),
        birth_date=payload.date_of_birth,
        adult_confirmed_at=datetime.now(UTC),
        display_name=payload.display_name,
        city=payload.city,
        bio=payload.bio,
        onboarding_completed=True,
        profile_submitted_at=datetime.now(UTC),
        profile_status="pending",
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return _admin_user_payload(user, [])


@router.patch("/users/{user_id}")
async def update_user(
    user_id: UUID,
    payload: UserUpdate,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail={"code": "user_not_found"})
    for key, value in payload.model_dump(exclude_unset=True).items():
        if (
            key == "phone"
            and value
            and await session.scalar(select(User.id).where(User.phone == value, User.id != user_id))
        ):
            raise HTTPException(status_code=409, detail={"code": "phone_already_registered"})
        setattr(user, key, value.strip() if isinstance(value, str) else value)
    await session.commit()
    await session.refresh(user)
    photos = (
        await session.scalars(
            select(ProfilePhoto).where(ProfilePhoto.user_id == user.id).order_by(ProfilePhoto.slot)
        )
    ).all()
    return _admin_user_payload(user, photos)


@router.patch("/users/{user_id}/role")
async def update_user_role(
    user_id: UUID,
    payload: UserRoleUpdate,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail={"code": "user_not_found"})
    user.role = payload.role
    await session.commit()
    await session.refresh(user)
    photos = (
        await session.scalars(
            select(ProfilePhoto).where(ProfilePhoto.user_id == user.id).order_by(ProfilePhoto.slot)
        )
    ).all()
    return _admin_user_payload(user, photos)


@router.delete("/users/{user_id}", status_code=204)
async def delete_user(
    user_id: UUID,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail={"code": "user_not_found"})
    photos = (
        await session.scalars(select(ProfilePhoto).where(ProfilePhoto.user_id == user_id))
    ).all()
    folder = Path(settings.uploads_directory).parent / "private-profile-photos"
    file_names = [photo.file_name for photo in photos]
    await session.delete(user)
    await session.commit()
    for file_name in file_names:
        try:
            (folder / file_name).unlink(missing_ok=True)
        except OSError:
            pass


@router.patch("/users/{user_id}/review")
async def review_user(
    user_id: UUID,
    payload: ReviewInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail={"code": "user_not_found"})
    reason = _review_reason(payload)
    user.profile_status = payload.status
    user.profile_review_reason = reason
    session.add(
        UserNotification(
            user_id=user.id,
            message=(
                "پروفایلت تأیید شد و برای دیگران نمایش داده می‌شود."
                if payload.status == "approved"
                else f"پروفایلت تأیید نشد: {reason}"
            ),
        )
    )
    await session.commit()
    photos = (
        await session.scalars(
            select(ProfilePhoto).where(ProfilePhoto.user_id == user.id).order_by(ProfilePhoto.slot)
        )
    ).all()
    return _admin_user_payload(user, photos)


@router.patch("/users/{user_id}/photos/{photo_id}/review")
async def review_photo(
    user_id: UUID,
    photo_id: UUID,
    payload: ReviewInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    photo = await session.scalar(
        select(ProfilePhoto).where(ProfilePhoto.id == photo_id, ProfilePhoto.user_id == user_id)
    )
    if photo is None:
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    reason = _review_reason(payload)
    photo.status = payload.status
    photo.review_reason = reason
    session.add(
        UserNotification(
            user_id=user_id,
            message=(
                f"عکس شمارهٔ {photo.slot} پروفایلت تأیید شد."
                if payload.status == "approved"
                else f"عکس شمارهٔ {photo.slot} تأیید نشد: {reason}"
            ),
        )
    )
    await session.commit()
    return {
        "id": str(photo.id),
        "slot": photo.slot,
        "status": photo.status,
        "review_reason": photo.review_reason,
    }


@router.get("/users/{user_id}/photos/{photo_id}/image")
async def admin_photo_image(
    user_id: UUID,
    photo_id: UUID,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    photo = await session.scalar(
        select(ProfilePhoto).where(ProfilePhoto.id == photo_id, ProfilePhoto.user_id == user_id)
    )
    if photo is None:
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    path = Path(settings.uploads_directory).parent / "private-profile-photos" / photo.file_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    return FileResponse(
        path, media_type="image/webp", headers={"Cache-Control": "private, no-store"}
    )


@router.patch("/events/{event_id}", response_model=AdminEvent)
async def update_event(
    event_id: int,
    payload: EventInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    event = await session.get(Event, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail={"code": "event_not_found"})
    conflict = await session.scalar(
        select(Event.id).where(Event.slug == payload.slug, Event.id != event_id)
    )
    if conflict is not None:
        raise HTTPException(status_code=409, detail={"code": "event_slug_conflict"})
    previous_cover_key = event.cover_media_key
    was_published = event.status == "published"
    for key, value in payload.model_dump().items():
        setattr(event, key, value)
    if event.status == "published" and not was_published:
        event.published_at = datetime.now(UTC)
    elif event.status != "published":
        event.published_at = None
    await session.commit()
    await session.refresh(event)
    if previous_cover_key != event.cover_media_key and previous_cover_key.startswith(
        "/media/events/"
    ):
        filename = previous_cover_key.rsplit("/", 1)[-1]
        if filename.endswith(".webp") and filename == Path(filename).name:
            still_used = await session.scalar(
                select(Event.id).where(Event.cover_media_key == previous_cover_key).limit(1)
            )
            if still_used is None:
                try:
                    (Path(settings.uploads_directory) / "events" / filename).unlink(missing_ok=True)
                except OSError:
                    pass
    return event


@router.get("/events/{event_id}/participants")
async def list_event_participants(
    event_id: int, _: None = Depends(require_admin), session: AsyncSession = Depends(get_session)
):
    if await session.get(Event, event_id) is None:
        raise HTTPException(status_code=404, detail={"code": "event_not_found"})
    rows = (
        await session.execute(
            select(EventRegistration, User)
            .join(User, User.id == EventRegistration.user_id)
            .where(EventRegistration.event_id == event_id)
            .order_by(EventRegistration.created_at.desc())
        )
    ).all()
    return [_registration_payload(registration, user) for registration, user in rows]


@router.post("/events/{event_id}/participants", status_code=201)
async def add_event_participant(
    event_id: int,
    payload: EventParticipantInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    async with session.begin():
        event = await session.scalar(select(Event).where(Event.id == event_id).with_for_update())
        user = await session.get(User, payload.user_id)
        if event is None:
            raise HTTPException(status_code=404, detail={"code": "event_not_found"})
        if user is None or not user.is_active or user.profile_status != "approved":
            raise HTTPException(status_code=422, detail={"code": "user_not_eligible"})
        if user.gender not in {"female", "male"}:
            raise HTTPException(status_code=422, detail={"code": "gender_required"})
        current = await session.scalar(
            select(EventRegistration)
            .where(EventRegistration.event_id == event_id, EventRegistration.user_id == user.id)
            .with_for_update()
        )
        if current and current.status == "confirmed":
            raise HTTPException(status_code=409, detail={"code": "participant_already_added"})
        limit = event.female_capacity if user.gender == "female" else event.male_capacity
        occupied = (
            await session.scalar(
                select(func.count(EventRegistration.id)).where(
                    EventRegistration.event_id == event_id,
                    EventRegistration.gender == user.gender,
                    EventRegistration.status.in_(["confirmed", "payment_submitted"])
                    | and_(
                        EventRegistration.status == "awaiting_payment",
                        EventRegistration.reserved_until > datetime.now(UTC),
                    ),
                )
            )
            or 0
        )
        if limit is not None and occupied >= limit:
            raise HTTPException(status_code=409, detail={"code": "gender_capacity_full"})
        if current is None:
            current = EventRegistration(
                event_id=event_id,
                user_id=user.id,
                gender=user.gender,
                amount_toman=event.price_toman or 0,
            )
            session.add(current)
        current.gender = user.gender
        current.status = "confirmed"
        current.amount_toman = event.price_toman or 0
        current.reserved_until = None
        current.admin_added = True
        session.add(
            UserNotification(
                user_id=user.id, message=f"ادمین تو را به رویداد «{event.title}» اضافه کرد."
            )
        )
        await session.flush()
    await session.refresh(current)
    return _registration_payload(current, user)


@router.delete("/events/{event_id}/participants/{user_id}")
async def remove_event_participant(
    event_id: int,
    user_id: UUID,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    registration = await session.scalar(
        select(EventRegistration)
        .where(EventRegistration.event_id == event_id, EventRegistration.user_id == user_id)
        .with_for_update()
    )
    if registration is None:
        raise HTTPException(status_code=404, detail={"code": "participant_not_found"})
    registration.status = "cancelled"
    registration.reserved_until = None
    event = await session.get(Event, event_id)
    session.add(
        UserNotification(
            user_id=user_id,
            message=(
                f"ثبت‌نامت در رویداد «{event.title if event else ''}"
                f"» لغو شد. برای وضعیت بازپرداخت با پشتیبانی تماس بگیر."
            ),
        )
    )
    await session.commit()
    return {"status": "cancelled"}


@router.patch("/events/{event_id}/participants/{user_id}/payment")
async def review_event_payment(
    event_id: int,
    user_id: UUID,
    payload: ReviewInput,
    _: None = Depends(require_admin_csrf),
    session: AsyncSession = Depends(get_session),
):
    registration = await session.scalar(
        select(EventRegistration)
        .where(EventRegistration.event_id == event_id, EventRegistration.user_id == user_id)
        .with_for_update()
    )
    if registration is None or registration.status != "payment_submitted":
        raise HTTPException(status_code=404, detail={"code": "payment_submission_not_found"})
    event = await session.get(Event, event_id)
    user = await session.get(User, user_id)
    if payload.status == "approved":
        registration.status = "confirmed"
        message = (
            f"پرداختت برای رویداد «{event.title if event else ''}» تأیید شد و ثبت‌نامت قطعی است."
        )
    else:
        registration.status = "rejected"
        message = (
            f"رسید پرداخت رویداد «{event.title if event else ''}"
            f"» تأیید نشد: "
            f"{(payload.reason_text or payload.reason_code or 'لطفاً با پشتیبانی تماس بگیر')}"
        )
    session.add(UserNotification(user_id=user_id, message=message))
    await session.commit()
    await session.refresh(registration)
    return _registration_payload(registration, user)


@router.get("/events/{event_id}/participants/{user_id}/receipt")
async def event_payment_receipt(
    event_id: int,
    user_id: UUID,
    _: None = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    registration = await session.scalar(
        select(EventRegistration).where(
            EventRegistration.event_id == event_id, EventRegistration.user_id == user_id
        )
    )
    if registration is None or not registration.receipt_file_name:
        raise HTTPException(status_code=404, detail={"code": "receipt_not_found"})
    name = registration.receipt_file_name
    if Path(name).name != name:
        raise HTTPException(status_code=404, detail={"code": "receipt_not_found"})
    path = Path(settings.uploads_directory).parent / "private-event-receipts" / name
    media_type = dict(RECEIPT_TYPES.values()).get(path.suffix.lower())
    if not path.is_file() or media_type is None:
        raise HTTPException(status_code=404, detail={"code": "receipt_not_found"})
    return FileResponse(
        path, media_type=media_type, headers={"Cache-Control": "private, no-store"}
    )
