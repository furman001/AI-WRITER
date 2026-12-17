"""Typed application settings.

Values come from environment variables, optionally from ``backend/.env``. Only settings that
Phase 1 actually uses are defined here; optional future integrations (AI providers, Supabase,
storage, search) are added in the phase that needs them, so the app starts without them.
"""

import json
from functools import lru_cache
from typing import Annotated, Any, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

Environment = Literal["development", "test", "production"]
LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]

ASYNC_DRIVER = "postgresql+asyncpg"


def normalize_database_url(raw: str) -> str:
    """Return a SQLAlchemy asyncpg URL.

    Accepts ``postgres://`` and ``postgresql://`` URLs (as copied from Supabase) and converts
    them to the asyncpg driver. Translates ``sslmode=`` (libpq) to ``ssl=`` (asyncpg).
    """
    try:
        url = make_url(raw.strip())
    except ArgumentError as exc:
        raise ValueError("DATABASE_URL is not a valid database URL") from exc

    driver = ASYNC_DRIVER if url.drivername in {"postgres", "postgresql"} else url.drivername
    if driver != ASYNC_DRIVER:
        raise ValueError(f"DATABASE_URL must use PostgreSQL with asyncpg ({ASYNC_DRIVER}://...)")

    query = dict(url.query)
    if "sslmode" in query:
        query["ssl"] = query.pop("sslmode")
    return url.set(drivername=driver, query=query).render_as_string(hide_password=False)


class Settings(BaseSettings):
    """Application settings."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "AI Writer"
    environment: Environment = "development"
    log_level: LogLevel = "INFO"
    log_json: bool | None = None

    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    # Supabase Auth (Phase 2). Optional: without it the app starts and protected routes answer 503.
    supabase_url: str | None = None
    supabase_jwt_audience: str = "authenticated"
    # Only these e-mail addresses may use the app (decision D12). Empty = nobody (fail closed).
    allowed_emails: Annotated[list[str], NoDecode] = []

    # How many seconds a token's issue/expiry times may differ from this computer's clock.
    # Small values only: a PC clock that is minutes wrong should be fixed, not tolerated.
    auth_clock_skew_seconds: int = Field(default=30, ge=0, le=600)

    # AI writing (Phase 5). The provider is chosen here, never in the browser (decision D3).
    # "gemini" needs GEMINI_API_KEY; "demo" returns canned text so the screens can be tried
    # without any key or network.
    ai_provider: Literal["gemini", "demo"] = "gemini"
    gemini_api_key: SecretStr | None = None
    # Free to change in backend/.env without touching code.
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_timeout_seconds: float = Field(default=60.0, gt=0, le=300)
    ai_max_input_chars: int = Field(default=20_000, ge=100, le=200_000)
    ai_requests_per_minute: int = Field(default=10, ge=1, le=600)

    # Web search for the Research panel (decision D6, ADR 0034). "brave" needs BRAVE_API_KEY;
    # "demo" returns canned results so the panel can be tried without a key.
    search_provider: Literal["brave", "demo"] = "brave"
    brave_api_key: SecretStr | None = None
    search_timeout_seconds: float = Field(default=10.0, gt=0, le=60)
    search_max_results: int = Field(default=10, ge=1, le=20)
    search_requests_per_minute: int = Field(default=10, ge=1, le=600)

    # File upload and processing (Phase 7). Originals are kept in a private local folder for now
    # (a StorageAdapter lets Supabase Storage replace it later). The folder is never web-served.
    storage_dir: str = "storage"
    max_upload_bytes: int = Field(default=10 * 1024 * 1024, ge=1024, le=100 * 1024 * 1024)
    max_image_bytes: int = Field(default=5 * 1024 * 1024, ge=1024, le=50 * 1024 * 1024)
    # Clean-up of pictures no document or saved version uses any more (ADR 0033).
    # "dry_run" only logs how many it would remove; "on" deletes; "off" does nothing.
    image_cleanup_mode: Literal["off", "dry_run", "on"] = "dry_run"
    image_cleanup_grace_hours: float = Field(default=24.0, ge=1, le=24 * 365)
    image_cleanup_interval_hours: float = Field(default=24.0, ge=0.01, le=24 * 30)
    max_ocr_pages: int = Field(default=20, ge=1, le=100)
    ocr_timeout_seconds: float = Field(default=120.0, gt=0, le=600)
    max_pdf_pages: int = Field(default=100, ge=1, le=2000)
    extract_timeout_seconds: float = Field(default=20.0, gt=0, le=300)
    # The job worker runs inside the API process by default; `python -m app.worker` runs it alone.
    job_worker_enabled: bool = True
    job_poll_seconds: float = Field(default=2.0, gt=0, le=60)

    database_url: SecretStr
    db_pool_size: int = Field(default=5, ge=1, le=50)
    db_max_overflow: int = Field(default=10, ge=0, le=100)
    db_pool_timeout: float = Field(default=30.0, gt=0)
    db_connect_timeout: float = Field(default=5.0, gt=0)
    db_ping_timeout: float = Field(default=3.0, gt=0)
    db_echo: bool = False

    @field_validator("log_json", mode="before")
    @classmethod
    def _empty_log_json_is_auto(cls, value: Any) -> Any:
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: Any) -> Any:
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                return json.loads(text)
            return [item.strip() for item in text.split(",") if item.strip()]
        return value

    @field_validator("allowed_emails", mode="before")
    @classmethod
    def _parse_allowed_emails(cls, value: Any) -> Any:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator("allowed_emails", mode="after")
    @classmethod
    def _normalize_allowed_emails(cls, value: list[str]) -> list[str]:
        return sorted({email.strip().lower() for email in value if email.strip()})

    @field_validator("gemini_api_key", mode="before")
    @classmethod
    def _empty_gemini_key_is_unset(cls, value: Any) -> Any:
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("brave_api_key", mode="before")
    @classmethod
    def _empty_brave_key_is_unset(cls, value: Any) -> Any:
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("supabase_url", mode="before")
    @classmethod
    def _normalize_supabase_url(cls, value: Any) -> Any:
        if isinstance(value, str):
            text = value.strip().rstrip("/")
            return text or None
        return value

    @field_validator("cors_origins", mode="after")
    @classmethod
    def _validate_cors_origins(cls, value: list[str]) -> list[str]:
        cleaned = [origin.rstrip("/") for origin in value]
        if "*" in cleaned:
            raise ValueError("CORS_ORIGINS must list explicit origins; '*' is not allowed")
        return cleaned

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_database_url(cls, value: Any) -> Any:
        if isinstance(value, SecretStr):
            value = value.get_secret_value()
        if isinstance(value, str):
            return SecretStr(normalize_database_url(value))
        return value

    @property
    def auth_issuer(self) -> str | None:
        """Expected ``iss`` claim of Supabase access tokens."""
        return f"{self.supabase_url}/auth/v1" if self.supabase_url else None

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def use_json_logs(self) -> bool:
        """JSON logs in production unless explicitly overridden."""
        return self.is_production if self.log_json is None else self.log_json


@lru_cache
def get_settings() -> Settings:
    """Load settings once per process. Raises a clear validation error if misconfigured."""
    return Settings()
