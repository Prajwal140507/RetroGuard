"""Validation and normalization for incoming IoT telemetry JSON payloads."""

from dataclasses import dataclass
from datetime import datetime, timezone
import math
import re

VALID_SOURCES = {"simulator", "hardware"}
VALID_RELAY_STATES = {"ON", "OFF", "UNKNOWN"}
VALID_RELAY_DEMO_STATES = {"ON", "OFF"}
DEVICE_ID_RE = re.compile(r"^[a-zA-Z0-9._-]{2,64}$")
SAMPLE_ID_RE = re.compile(r"^[a-zA-Z0-9._:-]{2,128}$")

# Plausible physical bounds for sensor failure / corrupted-frame detection
SENSOR_BOUNDS = {
    "voltage": (0.0, 500.0, "V"),
    "current": (0.0, 100.0, "A"),
    "temperature": (-40.0, 200.0, "°C"),
    "vibration": (0.0, 20.0, "g"),
}


@dataclass
class ValidatedTelemetry:
    device_id: str
    sample_id: str
    source: str
    is_demo: bool
    recorded_at: datetime
    voltage: float | None
    current: float | None
    temperature: float | None
    vibration: float | None
    relay_status: str
    scenario: str | None
    relay_demo_status: str | None
    relay_demo_remaining_seconds: int | None
    is_valid: bool
    data_quality: str
    quality_notes: str | None
    missing_fields: list[str]
    invalid_fields: list[str]


class TelemetrySchemaError(ValueError):
    """Raised when structural/type requirements of a telemetry frame fail."""

    def __init__(self, message: str, details: dict | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or {}


def parse_utc_timestamp(raw_ts: object) -> datetime:
    """Parse an ISO-8601 timestamp string and normalize to UTC."""
    if not isinstance(raw_ts, str) or not raw_ts.strip():
        raise TelemetrySchemaError("Field 'timestamp' must be a non-empty ISO-8601 string.")
    normalized = raw_ts.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise TelemetrySchemaError(
            "Field 'timestamp' is not a valid ISO-8601 datetime.",
            {"timestamp": raw_ts},
        ) from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_optional_sensor(
    payload: dict,
    field: str,
    missing_fields: list[str],
    invalid_fields: list[str],
    notes: list[str],
) -> float | None:
    if field not in payload or payload[field] is None:
        missing_fields.append(field)
        notes.append(f"Missing sensor channel '{field}'.")
        return None

    value = payload[field]
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TelemetrySchemaError(
            f"Sensor field '{field}' must be numeric or null.",
            {field: value},
        )

    numeric = float(value)
    if not math.isfinite(numeric):
        invalid_fields.append(field)
        notes.append(f"Non-finite sensor reading on '{field}'.")
        return None

    min_v, max_v, unit = SENSOR_BOUNDS[field]
    if numeric < min_v or numeric > max_v:
        invalid_fields.append(field)
        notes.append(
            f"Out-of-range '{field}' reading ({numeric} {unit}); expected [{min_v}, {max_v}] {unit}."
        )
        return numeric

    return round(numeric, 4)


def validate_telemetry_payload(payload: object) -> ValidatedTelemetry:
    """Validate incoming telemetry JSON against the standard RetroGuard contract."""
    if not isinstance(payload, dict):
        raise TelemetrySchemaError("Request body must be a JSON object.")

    device_id = payload.get("device_id")
    if not isinstance(device_id, str) or not DEVICE_ID_RE.match(device_id.strip()):
        raise TelemetrySchemaError(
            "Field 'device_id' must be 2-64 characters using letters, numbers, '.', '_', or '-'."
        )
    device_id = device_id.strip()

    sample_id = payload.get("sample_id")
    if not isinstance(sample_id, str) or not SAMPLE_ID_RE.match(sample_id.strip()):
        raise TelemetrySchemaError(
            "Field 'sample_id' must be 2-128 characters using letters, numbers, '.', '_', ':', or '-'."
        )
    sample_id = sample_id.strip()

    source = payload.get("source", "simulator")
    if not isinstance(source, str) or source.strip().lower() not in VALID_SOURCES:
        raise TelemetrySchemaError("Field 'source' must be 'simulator' or 'hardware'.")
    source = source.strip().lower()

    relay_status = payload.get("relay_status", "UNKNOWN")
    if not isinstance(relay_status, str) or relay_status.strip().upper() not in VALID_RELAY_STATES:
        raise TelemetrySchemaError("Field 'relay_status' must be 'ON', 'OFF', or 'UNKNOWN'.")
    relay_status = relay_status.strip().upper()

    recorded_at = parse_utc_timestamp(payload.get("timestamp"))

    scenario = payload.get("scenario")
    if scenario is not None:
        if not isinstance(scenario, str):
            raise TelemetrySchemaError("Optional field 'scenario' must be a string.")
        scenario = scenario.strip()[:64] or None

    raw_demo_status = payload.get("relay_demo_status")
    relay_demo_status: str | None = None
    if raw_demo_status is not None:
        if not isinstance(raw_demo_status, str) or raw_demo_status.strip().upper() not in VALID_RELAY_DEMO_STATES:
            raise TelemetrySchemaError(
                "Optional field 'relay_demo_status' must be 'ON' or 'OFF'.",
                {"relay_demo_status": raw_demo_status},
            )
        relay_demo_status = raw_demo_status.strip().upper()

    raw_demo_remaining = payload.get("relay_demo_remaining_seconds")
    relay_demo_remaining_seconds: int | None = None
    if raw_demo_remaining is not None:
        if isinstance(raw_demo_remaining, bool) or not isinstance(raw_demo_remaining, (int, float)):
            raise TelemetrySchemaError(
                "Optional field 'relay_demo_remaining_seconds' must be an integer between 0 and 30.",
                {"relay_demo_remaining_seconds": raw_demo_remaining},
            )
        rem_float = float(raw_demo_remaining)
        if not math.isfinite(rem_float) or not rem_float.is_integer():
            raise TelemetrySchemaError(
                "Optional field 'relay_demo_remaining_seconds' must be a whole integer between 0 and 30.",
                {"relay_demo_remaining_seconds": raw_demo_remaining},
            )
        rem_int = int(rem_float)
        if rem_int < 0 or rem_int > 30:
            raise TelemetrySchemaError(
                "Optional field 'relay_demo_remaining_seconds' must be between 0 and 30.",
                {"relay_demo_remaining_seconds": raw_demo_remaining},
            )
        relay_demo_remaining_seconds = rem_int

    missing_fields: list[str] = []
    invalid_fields: list[str] = []
    notes: list[str] = []

    voltage = _parse_optional_sensor(payload, "voltage", missing_fields, invalid_fields, notes)
    current = _parse_optional_sensor(payload, "current", missing_fields, invalid_fields, notes)
    temperature = _parse_optional_sensor(payload, "temperature", missing_fields, invalid_fields, notes)
    vibration = _parse_optional_sensor(payload, "vibration", missing_fields, invalid_fields, notes)

    if invalid_fields:
        data_quality = "invalid"
        is_valid = False
    elif missing_fields:
        data_quality = "partial"
        is_valid = False
    else:
        data_quality = "valid"
        is_valid = True

    return ValidatedTelemetry(
        device_id=device_id,
        sample_id=sample_id,
        source=source,
        is_demo=(source == "simulator"),
        recorded_at=recorded_at,
        voltage=voltage,
        current=current,
        temperature=temperature,
        vibration=vibration,
        relay_status=relay_status,
        scenario=scenario,
        relay_demo_status=relay_demo_status,
        relay_demo_remaining_seconds=relay_demo_remaining_seconds,
        is_valid=is_valid,
        data_quality=data_quality,
        quality_notes="; ".join(notes) if notes else None,
        missing_fields=missing_fields,
        invalid_fields=invalid_fields,
    )
