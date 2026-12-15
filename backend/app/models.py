from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Base metadata. Schema changes are created only by Alembic migrations."""
