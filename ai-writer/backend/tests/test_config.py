import tomllib

import pytest
from pydantic import ValidationError

from app import __version__
from app.core.config import Settings, normalize_database_url
from tests.conftest import BACKEND_DIR


def _settings(**values: object) -> Settings:
    return Settings(_env_file=None, **values)  # type: ignore[arg-type]


def test_missing_database_url_fails_with_clear_error(temp_env: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValidationError, match="database_url"):
        _settings()


def test_defaults_are_safe(temp_env: pytest.MonkeyPatch) -> None:
    settings = _settings(database_url="postgresql://u:p@localhost/db")

    assert settings.environment == "development"
    assert settings.cors_origins == ["http://localhost:5173", "http://127.0.0.1:5173"]
    assert settings.use_json_logs is False


def test_production_defaults_to_json_logs() -> None:
    settings = _settings(database_url="postgresql://u:p@h/db", environment="production")

    assert settings.use_json_logs is True
    assert (
        _settings(
            database_url="postgresql://u:p@h/db", environment="production", log_json=False
        ).use_json_logs
        is False
    )


def test_environment_variables_are_read(temp_env: pytest.MonkeyPatch) -> None:
    temp_env.setenv("DATABASE_URL", "postgresql://u:p@h/db")
    temp_env.setenv("ENVIRONMENT", "test")
    temp_env.setenv("CORS_ORIGINS", "https://a.example/, https://b.example")
    temp_env.setenv("LOG_JSON", "")

    settings = Settings(_env_file=None)

    assert settings.environment == "test"
    assert settings.cors_origins == ["https://a.example", "https://b.example"]
    assert settings.log_json is None


def test_cors_wildcard_is_rejected() -> None:
    with pytest.raises(ValidationError, match="explicit origins"):
        _settings(database_url="postgresql://u:p@h/db", cors_origins="*")


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("postgresql://u:p@h:5432/db", "postgresql+asyncpg://u:p@h:5432/db"),
        ("postgres://u:p@h/db", "postgresql+asyncpg://u:p@h/db"),
        ("postgresql+asyncpg://u:p@h/db", "postgresql+asyncpg://u:p@h/db"),
        ("postgresql://u:p@h/db?sslmode=require", "postgresql+asyncpg://u:p@h/db?ssl=require"),
    ],
)
def test_database_url_is_normalized(raw: str, expected: str) -> None:
    assert normalize_database_url(raw) == expected


@pytest.mark.parametrize("raw", ["mysql://u:p@h/db", "postgresql+psycopg://u:p@h/db", "not a url"])
def test_non_postgres_asyncpg_urls_are_rejected(raw: str) -> None:
    with pytest.raises(ValueError, match=r"DATABASE_URL"):
        normalize_database_url(raw)


def test_database_url_is_never_printed() -> None:
    settings = _settings(database_url="postgresql://user:s3cret-pass@h/db")

    assert "s3cret-pass" not in repr(settings)
    assert "s3cret-pass" not in str(settings)


def test_special_characters_in_password_survive_normalization() -> None:
    normalized = normalize_database_url("postgresql://user:p%40ss%2Fword@h/db")

    assert normalized == "postgresql+asyncpg://user:p%40ss%2Fword@h/db"


def test_package_version_matches_pyproject() -> None:
    pyproject = tomllib.loads((BACKEND_DIR / "pyproject.toml").read_text(encoding="utf-8"))

    assert pyproject["project"]["version"] == __version__
