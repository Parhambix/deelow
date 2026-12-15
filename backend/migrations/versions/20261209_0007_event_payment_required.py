"""Allow events whose ticket is paid outside the app.

Revision ID: 20261209_0007
Revises: 20261209_0006
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261209_0007"
down_revision: str | None = "20261209_0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column(
        "events",
        sa.Column("payment_required", sa.Boolean(), server_default=sa.true(), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("events", "payment_required")
