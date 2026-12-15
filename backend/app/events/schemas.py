from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class PublicEvent(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    title: str
    stage: str
    description: str
    starts_at: datetime | None
    ends_at: datetime | None
    price_toman: int | None = Field(default=None, ge=0)
    payment_required: bool = True
    cover_media_key: str
    female_capacity: int | None = None
    male_capacity: int | None = None
    female_registered: int = 0
    male_registered: int = 0
