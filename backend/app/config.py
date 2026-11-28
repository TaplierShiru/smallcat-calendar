from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables.

    All variables use the ``CALENDAR_`` prefix, e.g. ``CALENDAR_DATABASE_URL``.
    """

    model_config = SettingsConfigDict(
        env_prefix="CALENDAR_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Calendar API"
    version: str = "0.4.0"

    database_url: str = "postgresql+psycopg://calendar:calendar@localhost:5432/calendar"
    # local = Docker volume, s3 = any S3-compatible store (AWS, MinIO, GCS interop).
    storage_backend: Literal["local", "s3"] = "local"
    storage_dir: Path = Path("./data/files")
    max_upload_bytes: int = 10 * 1024 * 1024
    s3_bucket: str = ""
    s3_region: str | None = None
    s3_endpoint_url: str | None = None
    s3_access_key_id: str | None = None
    s3_secret_access_key: str | None = None
    s3_prefix: str = ""

    session_cookie_name: str = 'calendar_session'
    session_ttl_days: int = 14
    session_cookie_secure: bool = False
    session_cookie_samesite: str = "lax"
    invitation_ttl_days:int = 7

    cors_origins: str = "http://localhost:5173,http://localhost:8080"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
