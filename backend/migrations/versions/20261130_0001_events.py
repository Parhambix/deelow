"""Create event discovery foundation.

Revision ID: 20261130_0001
Revises:
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261130_0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("slug", sa.String(120), nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("stage", sa.String(32), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("registration_deadline", sa.DateTime(timezone=True), nullable=True),
        sa.Column("price_toman", sa.Integer(), nullable=True),
        sa.Column("capacity", sa.Integer(), nullable=True),
        sa.Column("cover_media_key", sa.String(500), nullable=True),
        sa.Column("location_visibility", sa.String(32), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('draft', 'published', 'registration_closed', 'ongoing', 'completed', 'cancelled')",
            name="ck_events_status",
        ),
        sa.CheckConstraint("price_toman >= 0", name="ck_events_price_nonnegative"),
        sa.UniqueConstraint("slug", name="uq_events_slug"),
    )
    op.create_index("ix_events_status_starts_at", "events", ["status", "starts_at"])
    op.execute("""
        INSERT INTO events (
            slug, title, stage, description, status, starts_at, ends_at,
            registration_deadline, price_toman, capacity, cover_media_key,
            location_visibility, published_at, created_at
        ) VALUES (
            'basti-match', 'بستی مچ', 'جرقه',
            'دوستت سینگله؟ براش دیت پیدا کن. با بستی‌ت بیا، معرفیش کن و بذار بقیه بفهمن چرا انقدر جذابه.',
            'draft', '2026-12-11T07:30:00Z', '2026-12-11T09:30:00Z',
            NULL, NULL, NULL, NULL, 'attendees', NULL, now()
        )
    """)


def downgrade() -> None:
    op.drop_index("ix_events_status_starts_at", table_name="events")
    op.drop_table("events")
