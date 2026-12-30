import hashlib
import re
import secrets
import string
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.images import normalize_profile_photo
from app.auth.models import Invitation, ProfilePhoto, User, UserNotification
from app.auth.password_reset import PasswordResetInput, consume_password_reset
from app.auth.sessions import (
    CSRF_COOKIE,
    SESSION_COOKIE,
    set_session_cookies,
    verify_current_session,
)
from app.core.database import get_session
from app.core.settings import settings
from app.events.models import EventRegistration
from app.social.models import Block

router = APIRouter(prefix="/auth", tags=["authentication"])
hasher = PasswordHasher()
attempts: dict[str, list[float]] = {}
PHONE_RE = re.compile(r"^(?:\+98|0098|98|0)?9\d{9}$")
INVITE_RE = re.compile(r"^[A-Z]{5}$")
RELATIONSHIP_INTENTS = {"serious_relationship", "meet_people", "friendship", "not_sure"}
ALLOWED_INTEREST_COUNTS = {
    "creativity": 16,
    "sports": 40,
    "going_out": 22,
    "staying_in": 16,
    "film_tv": 22,
    "reading": 18,
    "music": 26,
    "food_drink": 52,
    "traveling": 20,
    "pets": 10,
    "self_care": 14,
    "values_traits": 25,
    "values_allyship": 15,
}


def normalize_phone(value: str) -> str:
    value = value.strip()
    value = value.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
    value = re.sub(r"[\s()\-]", "", value)
    if not PHONE_RE.fullmatch(value):
        raise ValueError("شماره تلفن همراه معتبر نیست")
    digits = value.removeprefix("+98").removeprefix("0098").removeprefix("98")
    return "0" + digits if len(digits) == 10 else digits


class RegistrationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    invite_code: str = Field(min_length=5, max_length=5)
    phone: str = Field(min_length=10, max_length=20)
    password: str = Field(min_length=8, max_length=128)
    date_of_birth: date

    @field_validator("invite_code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        value = value.strip().upper()
        if not INVITE_RE.fullmatch(value):
            raise ValueError("کد دعوت باید پنج حرف انگلیسی باشد")
        return value

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return normalize_phone(value)


class LoginInput(BaseModel):
    phone: str = Field(min_length=10, max_length=20)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return normalize_phone(value)


class PhotoReorderInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    from_slot: int = Field(ge=1, le=6)
    to_slot: int = Field(ge=1, le=6)


class OnboardingInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str = Field(min_length=2, max_length=80)
    bio: str = Field(min_length=20, max_length=500)


class OnboardingDraftInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str | None = Field(default=None, min_length=2, max_length=80)
    bio: str | None = Field(default=None, min_length=20, max_length=500)


class OnboardingPreferencesInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    step: int = Field(ge=1, le=10)
    city: str | None = Field(default=None, min_length=2, max_length=80)
    gender: str | None = Field(default=None, pattern="^(female|male)$")
    match_preferences: list[str] | None = None
    relationship_intent: str | None = Field(
        default=None, pattern="^(serious_relationship|meet_people|friendship|not_sure)$"
    )
    relationship_intents: list[str] | None = None
    interests: list[str] | None = None
    languages: list[str] | None = None
    finished: bool = False

    @field_validator("match_preferences")
    @classmethod
    def validate_match_preferences(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and (
            not value or any(item not in {"female", "male"} for item in value)
        ):
            raise ValueError("invalid match preferences")
        return value

    @field_validator("relationship_intents")
    @classmethod
    def validate_relationship_intents(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and (
            not 1 <= len(value) <= 2
            or len(set(value)) != len(value)
            or any(item not in RELATIONSHIP_INTENTS for item in value)
        ):
            raise ValueError("choose one or two supported relationship intentions")
        return value

    @field_validator("interests")
    @classmethod
    def validate_interests(cls, value: list[str] | None) -> list[str] | None:
        legacy = {
            "gym",
            "yoga",
            "running",
            "cycling",
            "hiking",
            "dancing",
            "pilates",
            "swimming",
            "football",
            "tennis",
            "basketball",
            "martial_arts",
            "skiing",
            "climbing",
            "sports",
            "music",
            "live_music",
            "concerts",
            "festivals",
            "singing",
            "instruments",
            "art",
            "painting",
            "photography",
            "museums",
            "architecture",
            "fashion",
            "design",
            "crafts",
            "writing",
            "theatre",
            "travel",
            "weekend_trips",
            "beach",
            "nature",
            "camping",
            "road_trips",
            "languages",
            "history",
            "science",
            "technology",
            "entrepreneurship",
            "podcasts",
            "books",
            "learning",
            "volunteering",
            "environment",
            "politics",
            "coffee_tea",
            "brunch",
            "cooking",
            "foodie",
            "restaurants",
            "desserts",
            "kebab",
            "ghormeh_sabzi",
            "fesenjan",
            "gheymeh",
            "zereshk_polo",
            "baghali_polo",
            "joojeh_kebab",
            "dizi",
            "ash_resht_eh",
            "kashk_bademjan",
            "mirza_ghasemi",
            "tahchin",
            "tahdig",
            "pasta",
            "pizza",
            "lasagna",
            "sushi",
            "ramen",
            "burger",
            "tacos",
            "seafood",
            "noodles",
            "dumplings",
            "ice_cream",
            "chocolate",
            "movies",
            "cinema",
            "series",
            "documentaries",
            "anime",
            "comedy",
            "board_games",
            "video_games",
            "gaming",
            "karaoke",
            "trivia",
            "puzzles",
            "nightlife",
            "parties",
            "bars",
            "wine_tasting",
            "cats",
            "dogs",
            "wellness",
            "meditation",
            "astrology",
            "spirituality",
            "beauty",
            "knitting",
            "crocheting",
            "thrifting",
            "making_videos",
            "filmmaking",
            "pottery",
            "makeup",
            "netball",
            "badminton",
            "horse_riding",
            "hiit",
            "surfing",
            "skateboarding",
            "clubbing",
            "comedy_shows",
            "brunches",
            "baking",
            "health_food",
            "tea_lover",
            "mixology",
            "beer",
            "wine_time",
            "gin",
            "going_out_drinks",
            "book_clubs",
            "deep_chats",
            "time_offline",
            "mindfulness",
            "therapy",
            "nutrition",
            "sleeping_well",
            "houseplants",
            "kindness",
            "curiosity",
            "ambition",
            "open_mindedness",
            "family",
            "equality",
            "feminism",
            "animal_rights",
            "environmentalism",
            "mental_health",
            "human_rights",
            "lgbtq_allyship",
            "faloodeh",
            "saffron_ice_cream",
            "adassi",
            "koofteh",
            "kale_pacheh",
            "ash_e_jo",
            "samosa",
        }

        def supported(item: str) -> bool:
            if item in legacy:
                return True
            category, separator, number = item.rpartition("_")
            return bool(
                separator
                and number.isdigit()
                and category in ALLOWED_INTEREST_COUNTS
                and 1 <= int(number) <= ALLOWED_INTEREST_COUNTS[category]
            )

        if value is not None and (
            not 1 <= len(value) <= 5
            or len(set(value)) != len(value)
            or any(not supported(item) for item in value)
        ):
            raise ValueError("choose between one and five supported interests")
        return value

    @field_validator("languages")
    @classmethod
    def validate_languages(cls, value: list[str] | None) -> list[str] | None:
        allowed = {"fa", "en", "fr", "other"}
        if value is not None and (not value or any(item not in allowed for item in value)):
            raise ValueError("invalid languages")
        return value


class ProfileUpdateInput(OnboardingInput):
    city: str = Field(min_length=2, max_length=80)
    bio: str = Field(default="", max_length=500)
    gender: str | None = Field(default=None, pattern="^(female|male)$")
    match_preferences: list[str] | None = None
    relationship_intent: str | None = None
    relationship_intents: list[str] | None = None
    interests: list[str] | None = None
    languages: list[str] | None = None

    @field_validator("relationship_intents")
    @classmethod
    def validate_profile_relationship_intents(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and (
            not 1 <= len(value) <= 2
            or len(set(value)) != len(value)
            or any(item not in RELATIONSHIP_INTENTS for item in value)
        ):
            raise ValueError("choose one or two supported relationship intentions")
        return value


def _code_hash(value: str) -> str:
    return hashlib.sha256(value.strip().upper().encode()).hexdigest()


def _age_limit() -> date:
    return datetime.now(ZoneInfo("Asia/Tehran")).date()


def _session_payload(user: User) -> dict[str, object]:
    return {
        "authenticated": True,
        "user": {"id": str(user.id), "phone": user.phone, "display_name": user.display_name},
        "onboarding_required": not user.onboarding_completed,
    }


async def _check_attempts(request: Request) -> str:
    key = request.client.host if request.client else "unknown"
    now = time.time()
    recent = [stamp for stamp in attempts.get(key, []) if now - stamp < 900]
    if len(recent) >= 10:
        raise HTTPException(status_code=429, detail={"code": "login_rate_limited"})
    recent.append(now)
    attempts[key] = recent
    return key


async def _user_id(request: Request, session: AsyncSession, csrf: bool = False) -> UUID:
    return await verify_current_session(request, session, require_csrf=csrf)


@router.post("/invitations", status_code=201)
async def create_user_invitation(request: Request, session: AsyncSession = Depends(get_session)):
    user = await session.get(User, await _user_id(request, session, csrf=True))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if user.profile_status != "approved" or not user.onboarding_completed:
        raise HTTPException(status_code=403, detail={"code": "profile_approval_required"})
    while True:
        code = "".join(secrets.choice(string.ascii_uppercase) for _ in range(5))
        digest = _code_hash(code)
        if (
            await session.scalar(select(Invitation.id).where(Invitation.code_hash == digest))
            is None
        ):
            break
    expires_at = datetime.now(UTC).replace(microsecond=0) + timedelta(days=30)
    invitation = Invitation(
        code_hash=digest, expires_at=expires_at, max_redemptions=1, created_by=str(user.id)
    )
    session.add(invitation)
    await session.commit()
    return {"code": code, "expires_at": expires_at}


@router.post("/register", status_code=201)
async def register(
    payload: RegistrationInput,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    await _check_attempts(request)
    today = _age_limit()
    try:
        adult_cutoff = date(today.year - 18, today.month, today.day)
    except ValueError:
        adult_cutoff = date(today.year - 18, today.month, 28)
    if payload.date_of_birth > today or payload.date_of_birth > adult_cutoff:
        raise HTTPException(status_code=400, detail={"code": "adult_only"})
    async with session.begin():
        invitation = await session.scalar(
            select(Invitation)
            .where(Invitation.code_hash == _code_hash(payload.invite_code))
            .with_for_update()
        )
        if (
            invitation is None
            or not invitation.is_active
            or (invitation.expires_at and invitation.expires_at <= datetime.now(UTC))
            or invitation.redeemed_count >= invitation.max_redemptions
        ):
            raise HTTPException(status_code=400, detail={"code": "invalid_invitation"})
        if await session.scalar(select(User.id).where(User.phone == payload.phone)) is not None:
            raise HTTPException(status_code=409, detail={"code": "phone_already_registered"})
        user = User(
            phone=payload.phone,
            password_hash=hasher.hash(payload.password),
            birth_date=payload.date_of_birth,
            adult_confirmed_at=datetime.now(UTC),
            profile_status="pending",
        )
        invitation.redeemed_count += 1
        session.add(user)
        await session.flush()
    set_session_cookies(response, user.id, session_version=user.session_version)
    return _session_payload(user)


@router.post("/login")
async def login(
    payload: LoginInput,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    key = await _check_attempts(request)
    user = await session.scalar(select(User).where(User.phone == payload.phone))
    valid = False
    if user is not None:
        try:
            valid = hasher.verify(user.password_hash, payload.password)
        except (VerifyMismatchError, InvalidHashError):
            valid = False
    if not valid or user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "invalid_credentials"})
    attempts.pop(key, None)
    set_session_cookies(response, user.id, session_version=user.session_version)
    return _session_payload(user)


@router.post("/reset-password")
async def reset_password(
    payload: PasswordResetInput, response: Response, session: AsyncSession = Depends(get_session)
):
    # The reset token authorizes this operation; no existing session/OTP needed.
    response.headers["Cache-Control"] = "no-store"
    await consume_password_reset(session, payload)
    return {"reset": True}


@router.get("/session")
async def get_current_session(
    request: Request, response: Response, session: AsyncSession = Depends(get_session)
):
    user = await session.get(User, await _user_id(request, session))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    # Renew the signed expiry and both browser cookies together only after a
    # valid, active account was verified. Keep CSRF stable across concurrent
    # requests so an in-flight write does not fail during renewal.
    set_session_cookies(
        response,
        user.id,
        existing_csrf=request.cookies.get(CSRF_COOKIE),
        session_version=user.session_version,
    )
    return _session_payload(user)


def _profile_completion(user: User, has_photo: bool) -> int:
    fields = [
        (user.display_name, 15),
        (user.bio and len(user.bio.strip()) >= 20, 15),
        (has_photo, 20),
        (user.city, 10),
        (user.gender, 10),
        (user.match_preferences, 10),
        (user.relationship_intents or user.relationship_intent, 10),
        (user.interests, 5),
        (user.languages, 5),
    ]
    return sum(weight for value, weight in fields if value)


@router.get("/onboarding")
async def onboarding_state(request: Request, session: AsyncSession = Depends(get_session)):
    user = await session.get(User, await _user_id(request, session))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    has_photo = (
        await session.scalar(
            select(ProfilePhoto.id)
            .where(ProfilePhoto.user_id == user.id, ProfilePhoto.slot == 1)
            .limit(1)
        )
        is not None
    )
    return {
        "display_name": user.display_name,
        "bio": user.bio,
        "city": user.city,
        "gender": user.gender,
        "match_preferences": user.match_preferences or [],
        "relationship_intents": user.relationship_intents
        or ([user.relationship_intent] if user.relationship_intent else []),
        "relationship_intent": user.relationship_intent,
        "interests": user.interests or [],
        "languages": user.languages or [],
        "onboarding_step": user.onboarding_step,
        "onboarding_completed": user.onboarding_completed,
        "profile_submitted": user.profile_submitted_at is not None,
        "profile_status": user.profile_status,
        "profile_review_reason": user.profile_review_reason,
        "has_photo": has_photo,
    }


@router.patch("/onboarding/draft")
async def save_onboarding_draft(
    payload: OnboardingDraftInput, request: Request, session: AsyncSession = Depends(get_session)
):
    user = await session.get(User, await _user_id(request, session, csrf=True))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(user, key, value.strip())
    await session.commit()
    return {"saved": True}


@router.post("/onboarding/basic")
async def submit_basic_profile(
    payload: OnboardingInput, request: Request, session: AsyncSession = Depends(get_session)
):
    user = await session.get(User, await _user_id(request, session, csrf=True))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    has_photo = (
        await session.scalar(
            select(ProfilePhoto.id)
            .where(ProfilePhoto.user_id == user.id, ProfilePhoto.slot == 1)
            .limit(1)
        )
        is not None
    )
    if not has_photo:
        raise HTTPException(status_code=422, detail={"code": "profile_photo_required"})
    user.display_name = payload.display_name.strip()
    user.bio = payload.bio.strip()
    user.onboarding_step = max(user.onboarding_step, 4)
    user.profile_submitted_at = user.profile_submitted_at or datetime.now(UTC)
    user.profile_status = "pending"
    user.profile_review_reason = None
    await session.commit()
    return {
        "submitted": True,
        "profile_status": user.profile_status,
        "onboarding_step": user.onboarding_step,
    }


@router.patch("/onboarding/preferences")
async def save_onboarding_preferences(
    payload: OnboardingPreferencesInput,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    user = await session.get(User, await _user_id(request, session, csrf=True))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if user.profile_submitted_at is None:
        raise HTTPException(status_code=409, detail={"code": "basic_profile_not_submitted"})
    values = payload.model_dump(exclude={"step", "finished"}, exclude_unset=True)
    review_fields = {
        "city",
        "gender",
        "match_preferences",
        "relationship_intent",
        "relationship_intents",
        "interests",
        "languages",
    }
    changed_review_fields = any(
        key in review_fields and value != getattr(user, key) for key, value in values.items()
    )
    for key, value in values.items():
        setattr(user, key, value.strip() if isinstance(value, str) else value)
    if "relationship_intents" in values:
        user.relationship_intent = (
            user.relationship_intents[0] if user.relationship_intents else None
        )
    elif "relationship_intent" in values:
        user.relationship_intents = [user.relationship_intent] if user.relationship_intent else None
    if changed_review_fields:
        user.profile_status = "pending"
        user.profile_review_reason = None
    user.onboarding_step = max(user.onboarding_step, payload.step)
    if payload.finished:
        user.onboarding_completed = True
    await session.commit()
    return {**_session_payload(user), "onboarding_step": user.onboarding_step}


@router.get("/profile")
async def my_profile(request: Request, session: AsyncSession = Depends(get_session)):
    user = await session.get(User, await _user_id(request, session))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    photos = (
        await session.scalars(
            select(ProfilePhoto).where(ProfilePhoto.user_id == user.id).order_by(ProfilePhoto.slot)
        )
    ).all()
    has_photo = any(photo.slot == 1 for photo in photos)
    return {
        "id": str(user.id),
        "phone": user.phone,
        "role": user.role,
        "display_name": user.display_name,
        "age": _profile_age(user.birth_date),
        "city": user.city,
        "bio": user.bio,
        "profile_status": user.profile_status,
        "profile_review_reason": user.profile_review_reason,
        "gender": user.gender,
        "match_preferences": user.match_preferences or [],
        "relationship_intents": user.relationship_intents
        or ([user.relationship_intent] if user.relationship_intent else []),
        "relationship_intent": user.relationship_intent,
        "interests": user.interests or [],
        "languages": user.languages or [],
        "profile_completion": _profile_completion(user, has_photo),
        "onboarding_completed": user.onboarding_completed,
        "photos": [
            {
                "id": str(p.id),
                "slot": p.slot,
                "status": p.status,
                "review_reason": p.review_reason,
                "image_url": f"/api/v1/auth/profile-photos/{p.id}/image",
            }
            for p in photos
        ],
    }


@router.patch("/profile")
async def update_my_profile(
    payload: ProfileUpdateInput, request: Request, session: AsyncSession = Depends(get_session)
):
    user = await session.get(User, await _user_id(request, session, csrf=True))
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    values = payload.model_dump(exclude_unset=True)
    review_fields = {
        "display_name",
        "bio",
        "city",
        "gender",
        "match_preferences",
        "relationship_intent",
        "relationship_intents",
        "interests",
        "languages",
    }
    changed_review_fields = any(
        key in review_fields and value != getattr(user, key) for key, value in values.items()
    )
    for key, value in values.items():
        setattr(user, key, value.strip() if isinstance(value, str) else value)
    if "relationship_intents" in values:
        user.relationship_intent = (
            user.relationship_intents[0] if user.relationship_intents else None
        )
    elif "relationship_intent" in values:
        user.relationship_intents = [user.relationship_intent] if user.relationship_intent else None
    if changed_review_fields:
        user.profile_status = "pending"
        user.profile_review_reason = None
    await session.commit()
    return {"saved": True, "profile_status": user.profile_status}


@router.delete("/profile-photos/{photo_id}", status_code=204)
async def delete_profile_photo(
    photo_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = await _user_id(request, session, csrf=True)
    user = await session.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    photo = await session.scalar(
        select(ProfilePhoto).where(ProfilePhoto.id == photo_id, ProfilePhoto.user_id == user_id)
    )
    if photo is None:
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    if photo.slot == 1:
        raise HTTPException(status_code=409, detail={"code": "primary_photo_required"})
    path = Path(settings.uploads_directory).parent / "private-profile-photos" / photo.file_name
    user.profile_status = "pending"
    user.profile_review_reason = None
    await session.delete(photo)
    await session.commit()
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def _profile_age(birth_date: date) -> int:
    today = _age_limit()
    return (
        today.year
        - birth_date.year
        - ((today.month, today.day) < (birth_date.month, birth_date.day))
    )


def _public_profile_payload(user: User, photos: list[ProfilePhoto]) -> dict[str, object]:
    return {
        "id": str(user.id),
        "display_name": user.display_name,
        "age": _profile_age(user.birth_date),
        "role": user.role,
        "city": user.city,
        "bio": user.bio,
        "gender": user.gender,
        "match_preferences": user.match_preferences or [],
        "relationship_intents": user.relationship_intents
        or ([user.relationship_intent] if user.relationship_intent else []),
        "interests": user.interests or [],
        "languages": user.languages or [],
        "photos": [
            {
                "id": str(photo.id),
                "slot": photo.slot,
                "image_url": f"/api/v1/auth/profiles/{user.id}/photos/{photo.id}/image",
                "url": f"/api/v1/auth/profiles/{user.id}/photos/{photo.id}/image",
            }
            for photo in photos
        ],
    }


async def _can_view_approved_profile(session: AsyncSession, viewer: User, target: User) -> bool:
    if (
        viewer.id == target.id
        or not viewer.is_active
        or not target.is_active
        or viewer.gender not in {"female", "male"}
        or target.gender not in {"female", "male"}
        or viewer.gender == target.gender
        or viewer.profile_status != "approved"
        or target.profile_status != "approved"
        or not viewer.onboarding_completed
        or not target.onboarding_completed
    ):
        return False
    blocked = await session.scalar(
        select(Block.id)
        .where(
            or_(
                and_(Block.blocker_id == viewer.id, Block.blocked_id == target.id),
                and_(Block.blocker_id == target.id, Block.blocked_id == viewer.id),
            )
        )
        .limit(1)
    )
    if blocked:
        return False
    shared = await session.scalar(
        select(EventRegistration.id)
        .where(
            EventRegistration.user_id == viewer.id,
            EventRegistration.gender == viewer.gender,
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
    return shared is not None


@router.get("/profiles")
async def approved_profiles(request: Request, session: AsyncSession = Depends(get_session)):
    viewer = await session.get(User, await _user_id(request, session))
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if viewer.profile_status != "approved" or not viewer.onboarding_completed:
        raise HTTPException(status_code=403, detail={"code": "profile_approval_required"})
    if viewer.gender not in {"female", "male"}:
        raise HTTPException(status_code=403, detail={"code": "gender_required"})
    shared_events = select(EventRegistration.event_id).where(
        EventRegistration.user_id == viewer.id,
        EventRegistration.gender == viewer.gender,
        EventRegistration.status == "confirmed",
    )
    visible = (
        select(EventRegistration.id)
        .where(
            EventRegistration.user_id == User.id,
            EventRegistration.gender == User.gender,
            EventRegistration.status == "confirmed",
            EventRegistration.event_id.in_(shared_events),
        )
        .exists()
    )
    not_blocked = (
        ~select(Block.id)
        .where(
            or_(
                and_(Block.blocker_id == viewer.id, Block.blocked_id == User.id),
                and_(Block.blocker_id == User.id, Block.blocked_id == viewer.id),
            )
        )
        .exists()
    )
    users = (
        await session.scalars(
            select(User)
            .where(
                User.id != viewer.id,
                User.is_active.is_(True),
                User.gender != viewer.gender,
                User.gender.in_(["female", "male"]),
                User.profile_status == "approved",
                User.onboarding_completed.is_(True),
                visible,
                not_blocked,
            )
            .order_by(User.created_at.desc())
            .limit(100)
        )
    ).all()
    result = []
    for user in users:
        photos = (
            await session.scalars(
                select(ProfilePhoto)
                .where(ProfilePhoto.user_id == user.id, ProfilePhoto.status == "approved")
                .order_by(ProfilePhoto.slot)
            )
        ).all()
        result.append(_public_profile_payload(user, photos))
    return result


@router.get("/profiles/{user_id}")
async def approved_profile_detail(
    user_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    viewer = await session.get(User, await _user_id(request, session))
    user = await session.scalar(
        select(User).where(
            User.id == user_id,
            User.is_active.is_(True),
            User.profile_status == "approved",
            User.onboarding_completed.is_(True),
        )
    )
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if user is None or not await _can_view_approved_profile(session, viewer, user):
        raise HTTPException(status_code=404, detail={"code": "profile_not_found"})
    photos = (
        await session.scalars(
            select(ProfilePhoto)
            .where(ProfilePhoto.user_id == user.id, ProfilePhoto.status == "approved")
            .order_by(ProfilePhoto.slot)
        )
    ).all()
    return _public_profile_payload(user, photos)


@router.get("/profiles/{user_id}/photos/{photo_id}/image")
async def approved_profile_image(
    user_id: UUID, photo_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    viewer = await session.get(User, await _user_id(request, session))
    user = await session.get(User, user_id)
    photo = await session.scalar(
        select(ProfilePhoto).where(
            ProfilePhoto.id == photo_id,
            ProfilePhoto.user_id == user_id,
            ProfilePhoto.status == "approved",
        )
    )
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if user is None or not await _can_view_approved_profile(session, viewer, user) or photo is None:
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    path = Path(settings.uploads_directory).parent / "private-profile-photos" / photo.file_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    return FileResponse(
        path, media_type="image/webp", headers={"Cache-Control": "private, no-store"}
    )


@router.post("/profile-photos/reorder")
async def reorder_profile_photos(
    payload: PhotoReorderInput, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = await _user_id(request, session, csrf=True)
    user = await session.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    photos = (
        await session.scalars(
            select(ProfilePhoto)
            .where(ProfilePhoto.user_id == user_id)
            .order_by(ProfilePhoto.slot)
            .execution_options(populate_existing=True)
        )
    ).all()
    by_slot = {photo.slot: photo for photo in photos}
    source, target = by_slot.get(payload.from_slot), by_slot.get(payload.to_slot)
    if source is None or payload.from_slot == payload.to_slot:
        raise HTTPException(status_code=400, detail={"code": "invalid_photo_order"})
    if payload.from_slot == 1 and target is None:
        raise HTTPException(status_code=409, detail={"code": "primary_photo_required"})
    # Free the source slot before moving the target, preserving the unique constraint.
    source.slot = 0
    await session.flush()
    if target is not None:
        target.slot = payload.from_slot
        await session.flush()
    source.slot = payload.to_slot
    user.profile_status = "pending"
    user.profile_review_reason = None
    await session.commit()
    return {
        "photos": [
            {
                "id": str(photo.id),
                "slot": photo.slot,
                "status": photo.status,
                "review_reason": photo.review_reason,
                "image_url": f"/api/v1/auth/profile-photos/{photo.id}/image",
            }
            for photo in sorted(photos, key=lambda item: item.slot)
        ]
    }


@router.post("/profile-photos", status_code=201)
async def upload_profile_photo(
    slot: int,
    request: Request,
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_session),
):
    user_id = await _user_id(request, session, csrf=True)
    if not 1 <= slot <= 6:
        raise HTTPException(status_code=400, detail={"code": "invalid_photo_slot"})
    user = await session.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail={"code": "profile_photo_too_large"})
    data = await run_in_threadpool(normalize_profile_photo, data)
    # Serialize replacements for this user, including simultaneous uploads to one slot.
    user = await session.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    photo = await session.scalar(
        select(ProfilePhoto).where(ProfilePhoto.user_id == user.id, ProfilePhoto.slot == slot)
    )
    filename = f"{user.id.hex}-{slot}-{uuid4().hex}.webp"
    folder = Path(settings.uploads_directory).parent / "private-profile-photos"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / filename).write_bytes(data)
    old = None
    if photo is None:
        photo = ProfilePhoto(user_id=user.id, slot=slot, file_name=filename)
        session.add(photo)
    else:
        old = photo.file_name
        photo.file_name = filename
        photo.status = "pending"
        photo.review_reason = None
    user.profile_status = "pending"
    user.profile_review_reason = None
    await session.commit()
    await session.refresh(photo)
    if old:
        try:
            (folder / old).unlink(missing_ok=True)
        except OSError:
            pass
    return {
        "id": str(photo.id),
        "slot": photo.slot,
        "status": photo.status,
        "review_reason": photo.review_reason,
        "image_url": f"/api/v1/auth/profile-photos/{photo.id}/image",
    }


@router.get("/profile-photos/{photo_id}/image")
async def profile_photo_image(
    photo_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    user = await session.get(User, await _user_id(request, session))
    photo = await session.get(ProfilePhoto, photo_id)
    if user is None or photo is None or photo.user_id != user.id:
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    path = Path(settings.uploads_directory).parent / "private-profile-photos" / photo.file_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail={"code": "photo_not_found"})
    return FileResponse(
        path, media_type="image/webp", headers={"Cache-Control": "private, no-store"}
    )


@router.get("/notifications")
async def notifications(request: Request, session: AsyncSession = Depends(get_session)):
    user_id = await _user_id(request, session)
    rows = (
        await session.scalars(
            select(UserNotification)
            .where(UserNotification.user_id == user_id)
            .order_by(UserNotification.created_at.desc())
            .limit(50)
        )
    ).all()
    unread_count = (
        await session.scalar(
            select(func.count(UserNotification.id)).where(
                UserNotification.user_id == user_id, UserNotification.read_at.is_(None)
            )
        )
        or 0
    )
    return {
        "items": [
            {
                "id": str(item.id),
                "message": item.message,
                "read": item.read_at is not None,
                "created_at": item.created_at,
            }
            for item in rows
        ],
        "unread_count": unread_count,
    }


@router.post("/notifications/read-all")
async def read_all_notifications(request: Request, session: AsyncSession = Depends(get_session)):
    user_id = await _user_id(request, session, csrf=True)
    now = datetime.now(UTC)
    result = await session.execute(
        update(UserNotification)
        .where(
            UserNotification.user_id == user_id,
            UserNotification.read_at.is_(None),
        )
        .values(read_at=now)
    )
    await session.commit()
    return {"read": result.rowcount or 0}


@router.post("/notifications/{notification_id}/read")
async def read_notification(
    notification_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = await _user_id(request, session, csrf=True)
    item = await session.scalar(
        select(UserNotification).where(
            UserNotification.id == notification_id, UserNotification.user_id == user_id
        )
    )
    if item is None:
        raise HTTPException(status_code=404, detail={"code": "notification_not_found"})
    item.read_at = datetime.now(UTC)
    await session.commit()
    return {"read": True}


@router.post("/logout")
async def logout(
    request: Request, response: Response, session: AsyncSession = Depends(get_session)
):
    await _user_id(request, session, csrf=True)
    response.delete_cookie(SESSION_COOKIE, path="/api/v1")
    response.delete_cookie(SESSION_COOKIE, path="/api/v1/auth")
    response.delete_cookie(CSRF_COOKIE, path="/")
    return {"authenticated": False}


@router.get("/invitation-check/{code}")
async def invitation_check(code: str, session: AsyncSession = Depends(get_session)):
    if not INVITE_RE.fullmatch(code.upper()):
        return {"valid": False}
    invitation = await session.scalar(
        select(Invitation).where(Invitation.code_hash == _code_hash(code))
    )
    usable = bool(
        invitation
        and invitation.is_active
        and invitation.redeemed_count < invitation.max_redemptions
        and (not invitation.expires_at or invitation.expires_at > datetime.now(UTC))
    )
    return {"valid": usable}
