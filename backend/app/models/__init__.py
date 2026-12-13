"""SQLAlchemy models registry."""

from app.models.device import (
    Device,
    DeviceStatusHistory,
    HardwareRelayCommand,
    SimulatorCommandHistory,
    SimulatorState,
    ensure_utc,
    utc_now,
)
from app.models.settings import AppSetting, AuthorizedUser
from app.models.telemetry import (
    AiAnomalyRecord,
    Alert,
    ApplianceHealthRecord,
    EnergyRecord,
    SensorReading,
)

__all__ = [
    "AiAnomalyRecord",
    "Alert",
    "AppSetting",
    "ApplianceHealthRecord",
    "AuthorizedUser",
    "Device",
    "DeviceStatusHistory",
    "EnergyRecord",
    "HardwareRelayCommand",
    "SensorReading",
    "SimulatorCommandHistory",
    "SimulatorState",
    "ensure_utc",
    "utc_now",
]
