from functools import lru_cache
import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "GymSporties"
    ENVIRONMENT: str = "development"
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/gymsporties"
    SECRET_KEY: str = "dev-change-me-in-production-use-long-random-secret"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480
    CUSTOMER_SESSION_EXPIRE_DAYS: int = 365
    TIMEZONE: str = "Asia/Kolkata"
    DEFAULT_INVOICE_PREFIX: str = "GS"
    CORS_ORIGINS: str = "http://localhost:3000"
    OTP_PROVIDER: str = "sandbox"
    WHATSAPP_PROVIDER: str = "sandbox"
    SMS_PROVIDER: str = "sandbox"
    STORAGE_DIR: str = "./storage"
    COOKIE_SECURE: bool = False
    BLOB_READ_WRITE_TOKEN: str | None = None
    CLOUDINARY_CLOUD_NAME: str | None = None
    CLOUDINARY_UPLOAD_PRESET: str | None = None

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def sqlalchemy_database_url(self) -> str:
        url = self.DATABASE_URL
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def storage_path(self) -> Path:
        raw = "/tmp/storage" if (os.getenv("VERCEL") and self.STORAGE_DIR == "./storage") else self.STORAGE_DIR
        p = Path(raw)
        p.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
