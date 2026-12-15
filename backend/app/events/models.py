from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'published', 'registration_closed', "
            "'ongoing', 'completed', 'cancelled')",
            name="ck_events_status",
        ),
        CheckConstraint("price_toman >= 0", name="ck_events_price_nonnegative"),
        CheckConstraint(
            "female_capacity IS NULL OR female_capacity >= 0",
            name="ck_events_female_capacity_nonnegative",
        ),
        CheckConstraint(
            "male_capacity IS NULL OR male_capacity >= 0",
            name="ck_events_male_capacity_nonnegative",
        ),
        Index("ix_events_status_starts_at", "status", "starts_at"),
        UniqueConstraint("slug", name="uq_events_slug"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    stage: Mapped[str] = mapped_column(String(32), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft")
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    registration_deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    price_toman: Mapped[int | None] = mapped_column(Integer)
    payment_required: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    capacity: Mapped[int | None] = mapped_column(Integer)
    female_capacity: Mapped[int | None] = mapped_column(Integer)
    male_capacity: Mapped[int | None] = mapped_column(Integer)
    bank_name: Mapped[str | None] = mapped_column(String(100))
    card_number: Mapped[str | None] = mapped_column(String(32))
    card_holder: Mapped[str | None] = mapped_column(String(120))
    cover_media_key: Mapped[str] = mapped_column(String(500), nullable=False)
    location_visibility: Mapped[str] = mapped_column(
        String(32), nullable=False, default="attendees"
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )


class EventRegistration(Base):
    __tablename__ = "event_registrations"
    __table_args__ = (
        CheckConstraint("gender IN ('female', 'male')", name="ck_event_registrations_gender"),
        CheckConstraint(
            "status IN ('awaiting_payment', 'payment_submitted', "
            "'confirmed', 'waitlisted', 'cancelled', 'rejected')",
            name="ck_event_registrations_status",
        ),
        UniqueConstraint("event_id", "user_id", name="uq_event_registration_event_user"),
        Index("ix_event_registrations_event_status", "event_id", "status"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    event_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("events.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    gender: Mapped[str] = mapped_column(String(8), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="awaiting_payment")
    amount_toman: Mapped[int] = mapped_column(Integer, nullable=False)
    payment_reference: Mapped[str | None] = mapped_column(String(100))
    receipt_file_name: Mapped[str | None] = mapped_column(String(100))
    reserved_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    admin_added: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )
