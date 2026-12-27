from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, text

from app.events.queries import registration_counts


class CountingSession:
    def __init__(self, connection):
        self.connection = connection
        self.calls = 0

    async def execute(self, statement):
        self.calls += 1
        return self.connection.execute(statement)


@pytest.mark.asyncio
async def test_registration_counts_filter_and_group_in_one_query():
    # An isolated in-memory test; never connects to configured PostgreSQL.
    engine = create_engine("sqlite://")
    now = datetime.now(UTC)
    with engine.begin() as connection:
        connection.execute(text("""
            CREATE TABLE event_registrations (
                id INTEGER PRIMARY KEY, event_id INTEGER, gender TEXT,
                status TEXT, reserved_until DATETIME
            )
        """))
        connection.execute(
            text("""
                INSERT INTO event_registrations
                (event_id,gender,status,reserved_until) VALUES (:event,:gender,:status,:until)
            """),
            [
                {"event": event, "gender": gender, "status": status, "until": until}
                for event, gender, status, until in [
                    (1, "female", "confirmed", None),
                    (1, "female", "payment_submitted", None),
                    (1, "male", "awaiting_payment", now + timedelta(hours=1)),
                    (1, "male", "awaiting_payment", now - timedelta(hours=1)),
                    (1, "male", "waitlisted", None),
                    (2, "male", "confirmed", None),
                    (3, "female", "confirmed", None),
                ]
            ],
        )
        session = CountingSession(connection)
        assert await registration_counts(session, []) == {}
        assert session.calls == 0
        assert await registration_counts(session, [1, 2]) == {
            (1, "female"): 2,
            (1, "male"): 1,
            (2, "male"): 1,
        }
        assert session.calls == 1
    engine.dispose()
