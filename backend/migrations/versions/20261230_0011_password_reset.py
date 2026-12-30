"""Add one-time password reset tokens and per-account session versioning."""

import sqlalchemy as sa
from alembic import op

revision = "20261230_0011"
down_revision = "20261215_0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("password_reset_token_hash", sa.String(64), nullable=True))
    op.add_column(
        "users", sa.Column("password_reset_expires_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "users", sa.Column("session_version", sa.Integer(), server_default="0", nullable=False)
    )
    op.create_unique_constraint(
        "uq_users_password_reset_token_hash", "users", ["password_reset_token_hash"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_users_password_reset_token_hash", "users", type_="unique")
    op.drop_column("users", "session_version")
    op.drop_column("users", "password_reset_expires_at")
    op.drop_column("users", "password_reset_token_hash")
