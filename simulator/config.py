"""Environment-based configuration for the RetroGuard Virtual Arduino Simulator."""

from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def load_simulator_env(env_file: str | None = None) -> None:
    """Load simulator env vars from a specified file (e.g. .env.cloud) or default .env."""
    target_name = env_file or os.getenv("SIMULATOR_ENV_FILE", ".env")
    target_path = Path(target_name)
    if not target_path.is_absolute():
        target_path = PROJECT_ROOT / target_path
    if target_path.exists():
        load_dotenv(target_path, override=True)


load_simulator_env()


def _default_timeout(backend_url: str) -> float:
    raw = os.getenv("SIMULATOR_REQUEST_TIMEOUT_SECONDS")
    if raw:
        return float(raw)
    # Render Free tier web services can take 30-60s on cold start
    return 20.0 if backend_url.startswith("https://") else 5.0


def _default_retries(backend_url: str) -> int:
    raw = os.getenv("SIMULATOR_MAX_RETRIES")
    if raw:
        return int(raw)
    return 4 if backend_url.startswith("https://") else 3


@dataclass(frozen=True)
class SimulatorConfig:
    """Runtime settings for the Virtual Arduino HTTP client."""

    backend_url: str = os.getenv("SIMULATOR_BACKEND_URL", "http://127.0.0.1:5000").rstrip("/")
    device_id: str = os.getenv("SIMULATOR_DEVICE_ID", os.getenv("DEFAULT_DEVICE_ID", "retroguard-demo-001"))
    device_ingest_key: str = os.getenv("DEVICE_INGEST_KEY", "retroguard-demo-device-key-change-me")
    interval_seconds: float = float(os.getenv("SIMULATOR_INTERVAL_SECONDS", "2.0"))
    command_poll_interval_seconds: float = float(os.getenv("SIMULATOR_COMMAND_POLL_SECONDS", "0.5"))
    request_timeout_seconds: float = 0.0
    max_retries: int = 0
    max_reconnect_backoff_seconds: float = float(os.getenv("SIMULATOR_MAX_BACKOFF_SECONDS", "15.0"))
    sync_with_backend: bool = True

    def __post_init__(self) -> None:
        if self.request_timeout_seconds <= 0:
            object.__setattr__(self, "request_timeout_seconds", _default_timeout(self.backend_url))
        if self.max_retries <= 0:
            object.__setattr__(self, "max_retries", _default_retries(self.backend_url))

    @classmethod
    def from_env(cls, env_file: str | None = None) -> "SimulatorConfig":
        """Reload environment variables (e.g. .env.cloud) and build a fresh SimulatorConfig."""
        load_simulator_env(env_file)
        backend_url = os.getenv("SIMULATOR_BACKEND_URL", "http://127.0.0.1:5000").rstrip("/")
        return cls(
            backend_url=backend_url,
            device_id=os.getenv("SIMULATOR_DEVICE_ID", os.getenv("DEFAULT_DEVICE_ID", "retroguard-demo-001")).strip(),
            device_ingest_key=os.getenv("DEVICE_INGEST_KEY", "retroguard-demo-device-key-change-me").strip(),
            interval_seconds=float(os.getenv("SIMULATOR_INTERVAL_SECONDS", "2.0")),
            command_poll_interval_seconds=float(os.getenv("SIMULATOR_COMMAND_POLL_SECONDS", "0.5")),
            request_timeout_seconds=_default_timeout(backend_url),
            max_retries=_default_retries(backend_url),
            max_reconnect_backoff_seconds=float(os.getenv("SIMULATOR_MAX_BACKOFF_SECONDS", "15.0")),
        )

    @property
    def telemetry_url(self) -> str:
        return f"{self.backend_url}/api/v1/telemetry"

    @property
    def state_url(self) -> str:
        return f"{self.backend_url}/api/v1/simulator/state"

    @property
    def health_url(self) -> str:
        return f"{self.backend_url}/api/v1/health"
