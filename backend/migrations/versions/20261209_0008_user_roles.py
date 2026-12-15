"""Add user and admin profile roles.

Revision ID: 20261209_0008
Revises: 20261209_0007
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261209_0008"
down_revision: str | None = "20261209_0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("role", sa.String(length=16), server_default="user", nullable=False)
    )


def downgrade() -> None:
    op.drop_column("users", "role")
