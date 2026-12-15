"""Persist unmatch state without deleting conversations."""

import sqlalchemy as sa
from alembic import op

revision = "20261215_0010"
down_revision = "20261209_0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("matches", sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "matches",
        sa.Column(
            "ended_by_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("matches", "ended_by_id")
    op.drop_column("matches", "ended_at")
