from datetime import UTC, datetime

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.events.models import EventRegistration


async def registration_counts(
    session: AsyncSession, event_ids: list[int]
) -> dict[tuple[int, str], int]:
    """Get current occupied capacity for an event list in one SQL round trip."""
    if not event_ids:
        return {}
    now = datetime.now(UTC)
    rows = (
        await session.execute(
            select(
                EventRegistration.event_id,
                EventRegistration.gender,
                func.count(EventRegistration.id),
            )
            .where(
                EventRegistration.event_id.in_(event_ids),
                EventRegistration.status.in_(["confirmed", "payment_submitted"])
                | and_(
                    EventRegistration.status == "awaiting_payment",
                    EventRegistration.reserved_until > now,
                ),
            )
            .group_by(EventRegistration.event_id, EventRegistration.gender)
        )
    ).all()
    return {(event_id, gender): count for event_id, gender, count in rows}
