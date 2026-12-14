"""Application configuration loaded from environment variables."""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent

# Load root .env if present (never commits real secrets)
load_dotenv(PROJECT_ROOT / ".env")
load_dotenv(BASE_DIR / ".env")


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def resolve_physical_relay_control(value: str | None) -> bool:
    """Resolve physical relay authorization fail-closed (disabled by default)."""
    if value is None:
        return False
    return value.strip().lower() in {"true", "1"}


def _normalize_database_url(raw_url: str | None) -> str:
    """Ensure SQLAlchemy URL works cleanly for both SQLite and Render PostgreSQL."""
    if not raw_url:
        default_db = BASE_DIR / "instance" / "retroguard_local.db"
        default_db.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{default_db.as_posix()}"

    if raw_url.startswith("postgres://"):
        # Render/Heroku legacy scheme -> SQLAlchemy psycopg v3 driver
        return raw_url.replace("postgres://", "postgresql+psycopg://", 1)
    if raw_url.startswith("postgresql://") and "+" not in raw_url.split("://", 1)[0]:
        return raw_url.replace("postgresql://", "postgresql+psycopg://", 1)
    if raw_url.startswith("sqlite:///") and not raw_url.startswith("sqlite:////"):
        # Resolve relative sqlite path inside backend/instance
        rel_path = raw_url.removeprefix("sqlite:///")
        if "/" not in rel_path and "\\" not in rel_path:
            db_path = BASE_DIR / "instance" / rel_path
            db_path.parent.mkdir(parents=True, exist_ok=True)
            return f"sqlite:///{db_path.as_posix()}"
    return raw_url


class Config:
    """Base configuration shared across environments."""

    APP_NAME = "RetroGuard API"
    APP_VERSION = "1.0.0"

    FLASK_ENV = os.getenv("FLASK_ENV", "development").lower()
    DEBUG = False if FLASK_ENV == "production" else _parse_bool(os.getenv("FLASK_DEBUG"), False)

    SECRET_KEY = os.getenv("SECRET_KEY", "dev-insecure-secret-change-in-production")
    SQLALCHEMY_DATABASE_URI = _normalize_database_url(os.getenv("DATABASE_URL"))
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 300,
    }

    # Authentication keys (configured via environment)
    DEVICE_INGEST_KEY = os.getenv("DEVICE_INGEST_KEY", "retroguard-demo-device-key-change-me").strip()
    ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "retroguard-local-admin-key-change-me").strip()
    OPERATOR_USERNAME = os.getenv("OPERATOR_USERNAME", "operator").strip() or "operator"
    OPERATOR_PASSWORD = os.getenv("OPERATOR_PASSWORD", "retroguard-demo-pass")
    AUTH_TOKEN_TTL_SECONDS = int(os.getenv("AUTH_TOKEN_TTL_SECONDS", "43200"))
    # Enforce operator auth on telemetry/history/report reads in production by default
    REQUIRE_READ_AUTH = _parse_bool(
        os.getenv("REQUIRE_READ_AUTH"),
        default=(FLASK_ENV == "production"),
    )

    # AI Anomaly model startup setting
    AI_AUTO_TRAIN = _parse_bool(os.getenv("AI_AUTO_TRAIN"), True)

    # CORS configuration
    _raw_cors = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    )
    CORS_ORIGINS = [origin.strip() for origin in _raw_cors.split(",") if origin.strip()]

    # Rate limiting
    RATELIMIT_ENABLED = _parse_bool(os.getenv("RATELIMIT_ENABLED"), True)
    RATELIMIT_STORAGE_URI = os.getenv("RATELIMIT_STORAGE_URI", "memory://")
    RATELIMIT_DEFAULT = os.getenv("RATELIMIT_DEFAULT", "300 per minute")

    # Default demonstration device & thresholds
    DEFAULT_DEVICE_ID = os.getenv("DEFAULT_DEVICE_ID", "retroguard-demo-001")
    DEFAULT_APPLIANCE_NAME = os.getenv("DEFAULT_APPLIANCE_NAME", "DC Motor Demo Unit")
    DEFAULT_TARIFF_INR_PER_KWH = float(os.getenv("DEFAULT_TARIFF_INR_PER_KWH", "7.50"))
    DEVICE_OFFLINE_TIMEOUT_SECONDS = int(os.getenv("DEVICE_OFFLINE_TIMEOUT_SECONDS", "20"))
    MAX_ENERGY_GAP_SECONDS = int(os.getenv("MAX_ENERGY_GAP_SECONDS", "60"))

    # Physical relay safety lock — disabled by default and fail-closed unless explicitly authorized
    ALLOW_PHYSICAL_RELAY_CONTROL = resolve_physical_relay_control(
        os.getenv("ALLOW_PHYSICAL_RELAY_CONTROL")
    )

    @classmethod
    def validate_production_safety(cls) -> None:
        """Prevent local development default secrets from running in production."""
        if os.getenv("FLASK_ENV", "development").lower() != "production":
            return
        insecure_defaults = {
            "SECRET_KEY": ("dev-insecure-secret-change-in-production", "change-this-to-a-long-random-string-for-local-dev"),
            "DEVICE_INGEST_KEY": ("retroguard-demo-device-key-change-me",),
            "ADMIN_API_KEY": ("retroguard-local-admin-key-change-me",),
            "OPERATOR_PASSWORD": ("retroguard-demo-pass",),
        }
        for key_name, bad_values in insecure_defaults.items():
            val = os.getenv(key_name, getattr(cls, key_name, ""))
            if not val or val in bad_values:
                raise RuntimeError(
                    f"Production startup blocked: environment variable '{key_name}' must be set to a secure non-default value when FLASK_ENV=production."
                )


class TestingConfig(Config):
    """Isolated in-memory/temp configuration for pytest."""

    TESTING = True
    RATELIMIT_ENABLED = False
    ALLOW_PHYSICAL_RELAY_CONTROL = False
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    DEVICE_INGEST_KEY = "test-device-key"
    ADMIN_API_KEY = "test-admin-key"
    OPERATOR_USERNAME = "test-operator"
    OPERATOR_PASSWORD = "test-password"
