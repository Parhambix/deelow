"""Extended onboarding and event registration.

Revision ID: 20261201_0004
Revises: 20261130_0003
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261201_0004"
down_revision: str | None = "20261130_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("gender", sa.String(length=16), nullable=True))
    op.add_column("users", sa.Column("match_preferences", sa.JSON(), nullable=True))
    op.add_column("users", sa.Column("relationship_intent", sa.String(length=32), nullable=True))
    op.add_column("users", sa.Column("interests", sa.JSON(), nullable=True))
    op.add_column("users", sa.Column("languages", sa.JSON(), nullable=True))
    op.add_column(
        "users", sa.Column("onboarding_step", sa.Integer(), nullable=False, server_default="0")
    )
    op.add_column(
        "users", sa.Column("profile_submitted_at", sa.DateTime(timezone=True), nullable=True)
    )

    op.add_column("events", sa.Column("female_capacity", sa.Integer(), nullable=True))
    op.add_column("events", sa.Column("male_capacity", sa.Integer(), nullable=True))
    op.add_column("events", sa.Column("bank_name", sa.String(length=100), nullable=True))
    op.add_column("events", sa.Column("card_number", sa.String(length=32), nullable=True))
    op.add_column("events", sa.Column("card_holder", sa.String(length=120), nullable=True))
    op.create_check_constraint(
        "ck_events_female_capacity_nonnegative",
        "events",
        "female_capacity IS NULL OR female_capacity >= 0",
    )
    op.create_check_constraint(
        "ck_events_male_capacity_nonnegative",
        "events",
        "male_capacity IS NULL OR male_capacity >= 0",
    )

    op.create_table(
        "event_registrations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("event_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("gender", sa.String(length=8), nullable=False),
        sa.Column(
            "status", sa.String(length=24), nullable=False, server_default="awaiting_payment"
        ),
        sa.Column("amount_toman", sa.Integer(), nullable=False),
        sa.Column("payment_reference", sa.String(length=100), nullable=True),
        sa.Column("receipt_file_name", sa.String(length=100), nullable=True),
        sa.Column("reserved_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("admin_added", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("gender IN ('female', 'male')", name="ck_event_registrations_gender"),
        sa.CheckConstraint(
            "status IN ('awaiting_payment', 'payment_submitted', 'confirmed', 'waitlisted', 'cancelled', 'rejected')",
            name="ck_event_registrations_status",
        ),
        sa.ForeignKeyConstraint(["event_id"], ["events.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("event_id", "user_id", name="uq_event_registration_event_user"),
    )
    op.create_index(
        "ix_event_registrations_event_status", "event_registrations", ["event_id", "status"]
    )


def downgrade() -> None:
    op.drop_index("ix_event_registrations_event_status", table_name="event_registrations")
    op.drop_table("event_registrations")
    op.drop_constraint("ck_events_male_capacity_nonnegative", "events", type_="check")
    op.drop_constraint("ck_events_female_capacity_nonnegative", "events", type_="check")
    for column in ("card_holder", "card_number", "bank_name", "male_capacity", "female_capacity"):
        op.drop_column("events", column)
    for column in (
        "profile_submitted_at",
        "onboarding_step",
        "languages",
        "interests",
        "relationship_intent",
        "match_preferences",
        "gender",
    ):
        op.drop_column("users", column)
