"""Environment-based configuration for the RetroGuard Virtual Arduino Simulator."""

from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")


@dataclass(frozen=True)
class SimulatorConfig:
    """Runtime settings for the Virtual Arduino HTTP client."""

    backend_url: str = os.getenv("SIMULATOR_BACKEND_URL", "http://127.0.0.1:5000").rstrip("/")
    device_id: str = os.getenv("SIMULATOR_DEVICE_ID", os.getenv("DEFAULT_DEVICE_ID", "retroguard-demo-001"))
    device_ingest_key: str = os.getenv("DEVICE_INGEST_KEY", "retroguard-demo-device-key-change-me")
    interval_seconds: float = float(os.getenv("SIMULATOR_INTERVAL_SECONDS", "2.0"))
    request_timeout_seconds: float = float(os.getenv("SIMULATOR_REQUEST_TIMEOUT_SECONDS", "5.0"))
    max_retries: int = int(os.getenv("SIMULATOR_MAX_RETRIES", "3"))
    max_reconnect_backoff_seconds: float = float(os.getenv("SIMULATOR_MAX_BACKOFF_SECONDS", "15.0"))
    sync_with_backend: bool = True

    @property
    def telemetry_url(self) -> str:
        return f"{self.backend_url}/api/v1/telemetry"

    @property
    def state_url(self) -> str:
        return f"{self.backend_url}/api/v1/simulator/state"

    @property
    def health_url(self) -> str:
        return f"{self.backend_url}/api/v1/health"
