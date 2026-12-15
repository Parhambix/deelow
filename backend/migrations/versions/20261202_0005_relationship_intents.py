"""Allow users to choose two relationship intentions.

Revision ID: 20261202_0005
Revises: 20261201_0004
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261202_0005"
down_revision: str | None = "20261201_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("relationship_intents", sa.JSON(), nullable=True))
    op.execute(
        "UPDATE users SET relationship_intents = json_build_array(relationship_intent) "
        "WHERE relationship_intent IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_column("users", "relationship_intents")
