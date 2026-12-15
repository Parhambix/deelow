from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import ProfilePhoto, User, UserNotification
from app.auth.sessions import verify_session
from app.core.database import get_session
from app.core.settings import settings
from app.events.models import Event, EventRegistration
from app.events.schemas import PublicEvent
from app.social.models import Block

router = APIRouter(prefix="/events", tags=["events"])


def _registration_user(request: Request, csrf: bool = False) -> UUID:
    return verify_session(request, require_csrf=csrf)


async def _public_event(event: Event, session: AsyncSession) -> PublicEvent:
    now = datetime.now(UTC)
    female = await session.scalar(
        select(func.count(EventRegistration.id)).where(
            EventRegistration.event_id == event.id,
            EventRegistration.gender == "female",
            EventRegistration.status.in_(["confirmed", "payment_submitted"])
            | and_(
                EventRegistration.status == "awaiting_payment",
                EventRegistration.reserved_until > now,
            ),
        )
    )
    male = await session.scalar(
        select(func.count(EventRegistration.id)).where(
            EventRegistration.event_id == event.id,
            EventRegistration.gender == "male",
            EventRegistration.status.in_(["confirmed", "payment_submitted"])
            | and_(
                EventRegistration.status == "awaiting_payment",
                EventRegistration.reserved_until > now,
            ),
        )
    )
    return PublicEvent.model_validate(
        {
            **{column.name: getattr(event, column.name) for column in Event.__table__.columns},
            "female_registered": female or 0,
            "male_registered": male or 0,
        }
    )


@router.get("", response_model=list[PublicEvent])
async def list_events(
    stage: Literal["????", "???", "?? ??"] | None = None,
    search: str | None = None,
    starts_after: datetime | None = None,
    starts_before: datetime | None = None,
    limit: int = 20,
    session: AsyncSession = Depends(get_session),
) -> list[PublicEvent]:
    limit = min(max(limit, 1), 50)
    statement = select(Event).where(Event.status == "published")
    if stage:
        statement = statement.where(Event.stage == stage)
    if search:
        statement = statement.where(Event.title.ilike(f"%{search.strip()}%"))
    if starts_after:
        statement = statement.where(Event.starts_at >= starts_after)
    if starts_before:
        statement = statement.where(Event.starts_at <= starts_before)
    statement = statement.order_by(Event.starts_at.asc().nulls_last(), Event.id.desc()).limit(limit)
    events = (await session.scalars(statement)).all()
    return [await _public_event(event, session) for event in events]


@router.get("/{slug}", response_model=PublicEvent)
async def get_event(slug: str, session: AsyncSession = Depends(get_session)) -> PublicEvent:
    event = await session.scalar(
        select(Event).where(Event.slug == slug, Event.status == "published")
    )
    if event is None:
        raise HTTPException(status_code=404, detail={"code": "event_not_found"})
    return await _public_event(event, session)


@router.get("/{slug}/participants")
async def public_event_participants(
    request: Request, slug: str, session: AsyncSession = Depends(get_session)
):
    viewer_id = _registration_user(request)
    viewer = await session.get(User, viewer_id)
    if viewer is None or not viewer.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if viewer.profile_status != "approved" or not viewer.onboarding_completed:
        raise HTTPException(status_code=403, detail={"code": "profile_not_approved"})
    event = await session.scalar(
        select(Event).where(Event.slug == slug, Event.status == "published")
    )
    if event is None:
        raise HTTPException(status_code=404, detail={"code": "event_not_found"})
    viewer_registration = await session.scalar(
        select(EventRegistration).where(
            EventRegistration.event_id == event.id,
            EventRegistration.user_id == viewer.id,
            EventRegistration.status == "confirmed",
        )
    )
    if viewer_registration is None:
        raise HTTPException(status_code=403, detail={"code": "confirmed_registration_required"})
    if (
        viewer_registration.gender not in {"female", "male"}
        or viewer_registration.gender != viewer.gender
    ):
        raise HTTPException(status_code=403, detail={"code": "participant_gender_unavailable"})
    rows = (
        await session.execute(
            select(EventRegistration, User)
            .join(User, User.id == EventRegistration.user_id)
            .where(
                EventRegistration.event_id == event.id,
                EventRegistration.status == "confirmed",
                EventRegistration.gender != viewer_registration.gender,
                EventRegistration.gender == User.gender,
                User.gender.in_(["female", "male"]),
                User.gender != viewer.gender,
                EventRegistration.user_id != viewer.id,
                ~select(Block.id)
                .where(
                    ((Block.blocker_id == viewer.id) & (Block.blocked_id == User.id))
                    | ((Block.blocker_id == User.id) & (Block.blocked_id == viewer.id))
                )
                .exists(),
                User.is_active.is_(True),
                User.profile_status == "approved",
                User.onboarding_completed.is_(True),
            )
            .order_by(EventRegistration.created_at.asc())
        )
    ).all()
    participants = []
    for registration, user in rows:
        photo = await session.scalar(
            select(ProfilePhoto)
            .where(ProfilePhoto.user_id == user.id, ProfilePhoto.status == "approved")
            .order_by(ProfilePhoto.slot)
            .limit(1)
        )
        today = datetime.now(UTC).date()
        age = (
            today.year
            - user.birth_date.year
            - ((today.month, today.day) < (user.birth_date.month, user.birth_date.day))
        )
        participants.append(
            {
                "id": str(user.id),
                "display_name": user.display_name,
                "role": user.role,
                "age": age,
                "gender": registration.gender,
                "photo_url": f"/api/v1/auth/profiles/{user.id}/photos/{photo.id}/image"
                if photo
                else None,
            }
        )
    return {"event_id": event.id, "participants": participants}


@router.post("/{slug}/registrations")
async def start_registration(
    slug: str, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = _registration_user(request, csrf=True)
    user = await session.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail={"code": "auth_required"})
    if user.profile_status != "approved":
        raise HTTPException(status_code=403, detail={"code": "profile_not_approved"})
    if not user.onboarding_completed:
        raise HTTPException(status_code=403, detail={"code": "onboarding_incomplete"})
    if user.gender not in {"female", "male"}:
        raise HTTPException(status_code=422, detail={"code": "gender_required"})
    await session.commit()

    async with session.begin():
        event = await session.scalar(
            select(Event).where(Event.slug == slug, Event.status == "published").with_for_update()
        )
        if event is None:
            raise HTTPException(status_code=404, detail={"code": "event_not_found"})
        now = datetime.now(UTC)
        if event.registration_deadline and event.registration_deadline <= now:
            raise HTTPException(status_code=409, detail={"code": "registration_closed"})
        if event.starts_at and event.starts_at <= now:
            raise HTTPException(status_code=409, detail={"code": "event_already_started"})
        registration = await session.scalar(
            select(EventRegistration)
            .where(EventRegistration.event_id == event.id, EventRegistration.user_id == user.id)
            .with_for_update()
        )
        if registration and registration.status in {"confirmed", "payment_submitted"}:
            return {"status": registration.status, "registration_id": str(registration.id)}
        if (
            registration
            and registration.status == "awaiting_payment"
            and registration.reserved_until
            and registration.reserved_until > now
        ):
            return {
                "status": registration.status,
                "registration_id": str(registration.id),
                "reserved_until": registration.reserved_until,
                "payment": {
                    "amount_toman": registration.amount_toman,
                    "bank_name": event.bank_name,
                    "card_number": event.card_number,
                    "card_holder": event.card_holder,
                },
            }
        if registration and registration.status == "awaiting_payment":
            registration.status = "cancelled"
        capacity = event.female_capacity if user.gender == "female" else event.male_capacity
        active_statuses = ["confirmed", "payment_submitted"]
        count_statement = select(func.count(EventRegistration.id)).where(
            EventRegistration.event_id == event.id,
            EventRegistration.gender == user.gender,
            EventRegistration.status.in_(active_statuses)
            | and_(
                EventRegistration.status == "awaiting_payment",
                EventRegistration.reserved_until > now,
            ),
        )
        occupied = await session.scalar(count_statement) or 0
        if capacity is None or occupied >= capacity:
            if registration is None:
                registration = EventRegistration(
                    event_id=event.id,
                    user_id=user.id,
                    gender=user.gender,
                    status="waitlisted",
                    amount_toman=event.price_toman or 0,
                )
                session.add(registration)
            else:
                registration.status = "waitlisted"
                registration.gender = user.gender
                registration.amount_toman = event.price_toman or 0
            await session.flush()
            return {"status": "waitlisted", "registration_id": str(registration.id)}
        if (
            event.payment_required
            and event.price_toman
            and not all((event.bank_name, event.card_number, event.card_holder))
        ):
            raise HTTPException(status_code=503, detail={"code": "payment_details_unavailable"})
        if registration is None:
            registration = EventRegistration(
                event_id=event.id,
                user_id=user.id,
                gender=user.gender,
                amount_toman=event.price_toman or 0,
            )
            session.add(registration)
        registration.gender = user.gender
        registration.status = (
            "awaiting_payment"
            if event.payment_required and (event.price_toman or 0) > 0
            else "confirmed"
        )
        registration.amount_toman = event.price_toman or 0
        registration.reserved_until = (
            now + timedelta(minutes=20) if registration.status == "awaiting_payment" else None
        )
        await session.flush()
        if registration.status == "confirmed":
            session.add(
                UserNotification(
                    user_id=user.id, message=f"ثبت‌نامت در رویداد «{event.title}» قطعی شد."
                )
            )
            return {"status": "confirmed", "registration_id": str(registration.id)}
        return {
            "status": registration.status,
            "registration_id": str(registration.id),
            "reserved_until": registration.reserved_until,
            "payment": {
                "amount_toman": registration.amount_toman,
                "bank_name": event.bank_name,
                "card_number": event.card_number,
                "card_holder": event.card_holder,
            },
        }


@router.post("/registrations/{registration_id}/receipt")
async def submit_registration_receipt(
    registration_id: UUID,
    request: Request,
    payment_reference: str | None = Form(default=None),
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_session),
):
    user_id = _registration_user(request, csrf=True)
    registration = await session.get(EventRegistration, registration_id)
    if registration is None or registration.user_id != user_id:
        raise HTTPException(status_code=404, detail={"code": "registration_not_found"})
    if (
        registration.status != "awaiting_payment"
        or not registration.reserved_until
        or registration.reserved_until <= datetime.now(UTC)
    ):
        raise HTTPException(status_code=409, detail={"code": "payment_reservation_expired"})
    if file.content_type != "image/webp":
        raise HTTPException(status_code=415, detail={"code": "receipt_must_be_webp"})
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail={"code": "receipt_too_large"})
    if len(data) < 16 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise HTTPException(status_code=415, detail={"code": "invalid_webp_image"})
    filename = f"{registration.id.hex}-{int(datetime.now(UTC).timestamp())}.webp"
    folder = Path(settings.uploads_directory).parent / "private-event-receipts"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / filename).write_bytes(data)
    registration.receipt_file_name = filename
    registration.payment_reference = (payment_reference or "").strip()[:100] or None
    registration.status = "payment_submitted"
    registration.reserved_until = None
    event = await session.get(Event, registration.event_id)
    if event:
        session.add(
            UserNotification(
                user_id=user_id,
                message=f"رسید پرداخت رویداد «{event.title}» ارسال شد و در انتظار بررسی است.",
            )
        )
    await session.commit()
    return {"status": registration.status}


@router.get("/registrations/me")
async def my_registrations(request: Request, session: AsyncSession = Depends(get_session)):
    user_id = _registration_user(request)
    rows = (
        await session.scalars(
            select(EventRegistration)
            .where(EventRegistration.user_id == user_id)
            .order_by(EventRegistration.created_at.desc())
        )
    ).all()
    return [
        {
            "id": str(row.id),
            "event_id": row.event_id,
            "status": row.status,
            "gender": row.gender,
            "amount_toman": row.amount_toman,
            "reserved_until": row.reserved_until,
            "payment_reference": row.payment_reference,
        }
        for row in rows
    ]


@router.post("/registrations/{registration_id}/cancel")
async def cancel_registration(
    registration_id: UUID, request: Request, session: AsyncSession = Depends(get_session)
):
    user_id = _registration_user(request, csrf=True)
    registration = await session.scalar(
        select(EventRegistration)
        .where(EventRegistration.id == registration_id, EventRegistration.user_id == user_id)
        .with_for_update()
    )
    if registration is None:
        raise HTTPException(status_code=404, detail={"code": "registration_not_found"})
    if registration.status == "confirmed":
        raise HTTPException(status_code=409, detail={"code": "contact_support_to_cancel_confirmed"})
    registration.status = "cancelled"
    await session.commit()
    return {"status": registration.status}
