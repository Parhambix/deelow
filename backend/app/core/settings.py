from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "development"
    app_secret_key: str = Field(min_length=32)
    public_app_url: str = "http://localhost:4173"
    database_url: str = "postgresql+asyncpg://deelow:change-me@localhost:5432/deelow"
    redis_url: str = "redis://localhost:6379/0"
    redis_key_prefix: str = "deelow:v1"
    cors_origins_raw: str = Field(default="http://localhost:4173", validation_alias="CORS_ORIGINS")
    uploads_directory: str = "./media"
    max_upload_bytes: int = 15_728_640
    admin_password_hash: str = Field(default="", validation_alias="ADMIN_PASSWORD_HASH")
    admin_session_ttl_seconds: int = 28_800
    admin_cookie_secure: bool = False

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
