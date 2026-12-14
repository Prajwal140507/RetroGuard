"""Core telemetry ingestion pipeline and device initialization helpers."""

from datetime import datetime, timedelta, timezone
import json
from flask import current_app
from app.analytics.ai_anomaly import predict_anomaly, serialize_deviations
from app.analytics.energy_engine import (
    compute_instantaneous_power_w,
    integrate_energy_for_reading,
)
from app.analytics.health_engine import evaluate_device_health
from app.extensions import db
from app.models import (
    AiAnomalyRecord,
    AppSetting,
    Device,
    DeviceStatusHistory,
    SensorReading,
    SimulatorState,
    ensure_utc,
)
from app.services.alert_service import evaluate_alerts_for_reading
from app.services.relay_command_service import checkout_pending_command_for_hardware
from app.validation.telemetry_schema import (
    TelemetrySchemaError,
    validate_telemetry_payload,
)


def _infer_device_source(device_id: str, explicit_source: str | None = None) -> str:
    if explicit_source in {"simulator", "hardware"}:
        return explicit_source
    lowered = device_id.strip().lower()
    if lowered.startswith("retroguard-hw") or "-hw-" in lowered or lowered.endswith("-hw") or "hardware" in lowered:
        return "hardware"
    return "simulator"


HARDWARE_6V_PROFILE_DEFAULTS = {
    "overvoltage_v": 6.8,
    "undervoltage_v": 4.8,
    "overcurrent_a": 0.35,
    "overtemperature_c": 45.0,
    "vibration_warning_g": 0.25,
    "vibration_critical_g": 0.50,
    "idle_current_threshold_a": 0.010,
}


def ensure_default_device_seeded() -> Device:
    """Create the default demo device (with simulator state) and hardware device slot if absent."""
    default_id = current_app.config["DEFAULT_DEVICE_ID"]
    device, _ = get_or_create_device_and_settings(
        device_id=default_id,
        source="simulator",
        appliance_name=current_app.config["DEFAULT_APPLIANCE_NAME"],
    )
    if SimulatorState.query.filter_by(device_id=device.id).first() is None:
        db.session.add(
            SimulatorState(
                device_id=device.id,
                is_running=False,
                scenario="normal",
                relay_status="ON",
                interval_seconds=2.0,
                simulate_offline=False,
            )
        )

    # Register a clean, offline-by-default hardware device slot for UNO R4 WiFi (no SimulatorState)
    hw_id = current_app.config.get("DEFAULT_HARDWARE_DEVICE_ID", "retroguard-hw-001")
    if hw_id != default_id:
        get_or_create_device_and_settings(
            device_id=hw_id,
            source="hardware",
            appliance_name="DC Motor Hardware Unit (UNO R4 WiFi)",
        )

    db.session.commit()
    return device


def get_or_create_device_and_settings(
    device_id: str,
    source: str | None = None,
    appliance_name: str | None = None,
) -> tuple[Device, AppSetting]:
    """Fetch or create a Device and its matching AppSetting row, preserving source isolation."""
    resolved_source = _infer_device_source(device_id, source)
    device = db.session.get(Device, device_id)
    if device is None:
        default_name = (
            "DC Motor Hardware Unit (UNO R4 WiFi)"
            if resolved_source == "hardware"
            else current_app.config.get("DEFAULT_APPLIANCE_NAME", device_id)
        )
        device = Device(
            id=device_id,
            name=appliance_name or default_name,
            appliance_type="dc_motor",
            source_type=resolved_source,
            is_demo=(resolved_source == "simulator"),
            tariff_inr_per_kwh=current_app.config["DEFAULT_TARIFF_INR_PER_KWH"],
            offline_timeout_seconds=current_app.config["DEVICE_OFFLINE_TIMEOUT_SECONDS"],
        )
        db.session.add(device)
        db.session.flush()

    settings = AppSetting.query.filter_by(device_id=device_id).first()
    if settings is None:
        if device.source_type == "hardware":
            settings = AppSetting(
                device_id=device_id,
                appliance_name=device.name,
                tariff_inr_per_kwh=device.tariff_inr_per_kwh,
                offline_timeout_seconds=device.offline_timeout_seconds,
                demo_mode=False,
                **HARDWARE_6V_PROFILE_DEFAULTS,
            )
        else:
            settings = AppSetting(
                device_id=device_id,
                appliance_name=device.name,
                tariff_inr_per_kwh=device.tariff_inr_per_kwh,
                offline_timeout_seconds=device.offline_timeout_seconds,
                demo_mode=True,
            )
        db.session.add(settings)
        db.session.flush()

    return device, settings


def _determine_operating_status(
    relay_status: str,
    current_a: float | None,
    data_quality: str,
    idle_current_threshold_a: float,
    voltage_v: float | None = None,
    undervoltage_v: float | None = None,
) -> str:
    if data_quality == "invalid":
        return "FAULT"
    if relay_status == "OFF":
        return "STANDBY"
    if (
        voltage_v is not None
        and undervoltage_v is not None
        and voltage_v < (undervoltage_v * 0.65)
        and (current_a is None or current_a <= idle_current_threshold_a)
    ):
        # Supply disconnected / unpowered rail (distinct from active powered IDLE or FAULT)
        return "STANDBY"
    if current_a is not None and current_a <= idle_current_threshold_a:
        return "IDLE"
    return "RUNNING"


def ingest_telemetry(payload: object) -> tuple[dict, int]:
    """Validate, deduplicate, persist, and analyze a single telemetry frame."""
    validated = validate_telemetry_payload(payload)

    existing = SensorReading.query.filter_by(
        device_id=validated.device_id,
        sample_id=validated.sample_id,
    ).first()
    if existing is not None:
        return (
            {
                "status": "duplicate",
                "duplicate": True,
                "message": "Duplicate sample_id ignored to prevent double-counting.",
                "reading": existing.to_dict(),
            },
            409,
        )

    existing_device = db.session.get(Device, validated.device_id)
    if existing_device is not None and existing_device.source_type != validated.source:
        raise TelemetrySchemaError(
            f"Device '{validated.device_id}' is registered as '{existing_device.source_type}' and cannot ingest '{validated.source}' telemetry.",
            {"device_id": validated.device_id, "expected_source": existing_device.source_type, "received_source": validated.source},
        )

    device, settings = get_or_create_device_and_settings(
        device_id=validated.device_id,
        source=validated.source,
    )

    was_offline = (
        device.last_seen_at is None
        or device.last_operating_status == "OFFLINE"
        or (validated.recorded_at - ensure_utc(device.last_seen_at)).total_seconds()
        > settings.offline_timeout_seconds
    )

    power_w = compute_instantaneous_power_w(
        validated.voltage,
        validated.current,
        validated.data_quality,
    )
    operating_status = _determine_operating_status(
        validated.relay_status,
        validated.current,
        validated.data_quality,
        settings.idle_current_threshold_a,
        voltage_v=validated.voltage if "voltage" not in validated.invalid_fields else None,
        undervoltage_v=settings.undervoltage_v,
    )

    reading = SensorReading(
        device_id=validated.device_id,
        sample_id=validated.sample_id,
        source=validated.source,
        is_demo=validated.is_demo,
        recorded_at=validated.recorded_at,
        voltage=validated.voltage if "voltage" not in validated.invalid_fields else None,
        current=validated.current if "current" not in validated.invalid_fields else None,
        temperature=validated.temperature if "temperature" not in validated.invalid_fields else None,
        vibration=validated.vibration if "vibration" not in validated.invalid_fields else None,
        power_w=power_w,
        relay_status=validated.relay_status,
        operating_status=operating_status,
        is_valid=validated.is_valid,
        data_quality=validated.data_quality,
        quality_notes=validated.quality_notes,
        scenario=validated.scenario,
        relay_demo_status=validated.relay_demo_status,
        relay_demo_remaining_seconds=validated.relay_demo_remaining_seconds,
    )
    db.session.add(reading)
    db.session.flush()

    energy_rec = integrate_energy_for_reading(
        reading=reading,
        tariff_inr_per_kwh=settings.tariff_inr_per_kwh,
        max_gap_seconds=current_app.config["MAX_ENERGY_GAP_SECONDS"],
    )

    device.source_type = validated.source
    device.is_demo = validated.is_demo
    device.last_seen_at = validated.recorded_at
    device.last_sample_id = validated.sample_id
    device.last_relay_status = validated.relay_status
    device.last_operating_status = operating_status

    if was_offline:
        db.session.add(
            DeviceStatusHistory(
                device_id=device.id,
                source=validated.source,
                is_demo=validated.is_demo,
                connectivity_status="reconnected" if device.created_at != device.updated_at else "online",
                operating_status=operating_status,
                relay_status=validated.relay_status,
                reason="Telemetry stream active.",
                recorded_at=validated.recorded_at,
            )
        )

    health_summary = evaluate_device_health(
        device=device,
        settings=settings,
        source=validated.source,
        persist_record=True,
    )

    # Experimental AI anomaly inference (kept isolated and failure-safe)
    try:
        ai_result = predict_anomaly(
            voltage=reading.voltage,
            current=reading.current,
            temperature=reading.temperature,
            vibration=reading.vibration,
            power_w=reading.power_w,
            data_quality=reading.data_quality,
        )
    except Exception:
        ai_result = {
            "available": False,
            "is_anomaly": False,
            "behavior_label": "Unavailable",
            "anomaly_score": None,
            "raw_decision_score": None,
            "model_version": "unavailable",
            "contributing_deviations": [],
            "explanation": "AI anomaly module unavailable; threshold analytics remain active.",
        }

    if reading.data_quality == "valid":
        db.session.add(
            AiAnomalyRecord(
                device_id=device.id,
                reading_id=reading.id,
                source=reading.source,
                is_demo=reading.is_demo,
                evaluated_at=validated.recorded_at,
                available=bool(ai_result.get("available")),
                is_anomaly=bool(ai_result.get("is_anomaly")),
                behavior_label=str(ai_result.get("behavior_label", "Unavailable")),
                anomaly_score=ai_result.get("anomaly_score"),
                raw_decision_score=ai_result.get("raw_decision_score"),
                model_version=str(ai_result.get("model_version", "unavailable")),
                deviations_json=serialize_deviations(ai_result.get("contributing_deviations", [])),
                explanation=str(ai_result.get("explanation", "")),
            )
        )

    alerts = evaluate_alerts_for_reading(
        reading=reading,
        settings=settings,
        health_summary=health_summary,
        ai_result=ai_result,
    )
    db.session.commit()

    response_body: dict = {
        "status": "accepted" if validated.data_quality != "invalid" else "rejected_invalid_reading",
        "duplicate": False,
    }
    if validated.source == "hardware":
        response_body["physical_relay_control_enabled"] = bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"])
        response_body["pending_command"] = checkout_pending_command_for_hardware(device.id)

    response_body["reading"] = reading.to_dict()
    response_body["energy_increment"] = energy_rec.to_dict()
    response_body["health"] = health_summary
    response_body["ai_anomaly"] = ai_result
    response_body["alerts_triggered"] = [a.to_dict() for a in alerts]

    if validated.source == "simulator":
        sim_state = SimulatorState.query.filter_by(device_id=device.id).first()
        if sim_state is not None:
            response_body["simulator"] = {
                "device_id": sim_state.device_id,
                "is_running": sim_state.is_running,
                "scenario": sim_state.scenario,
                "relay_status": sim_state.relay_status,
                "interval_seconds": sim_state.interval_seconds,
                "simulate_offline": sim_state.simulate_offline,
                "overrides": json.loads(sim_state.overrides_json) if sim_state.overrides_json else {},
                "target_mode": "simulator",
                "updated_at": ensure_utc(sim_state.updated_at).isoformat(),
            }

    if validated.data_quality == "invalid":
        response_body["error"] = "INVALID_SENSOR_READING"
        response_body["message"] = validated.quality_notes
        return response_body, 422

    return response_body, 201


def seed_demo_dataset(count: int = 12) -> dict:
    """Populate a clearly labelled historical demonstration dataset for quick offline preview."""
    ensure_default_device_seeded()
    device_id = current_app.config["DEFAULT_DEVICE_ID"]
    now = datetime.now(timezone.utc)
    inserted = 0

    for idx in range(count):
        ts = now - timedelta(seconds=(count - 1 - idx) * 2)
        sample_id = f"seed-demo-{int(ts.timestamp())}-{idx:03d}"
        payload = {
            "device_id": device_id,
            "sample_id": sample_id,
            "source": "simulator",
            "timestamp": ts.isoformat().replace("+00:00", "Z"),
            "voltage": round(5.0 + ((idx % 3) - 1) * 0.04, 3),
            "current": round(0.25 + (idx % 4) * 0.015, 3),
            "temperature": round(29.2 + idx * 0.12, 2),
            "vibration": round(0.07 + (idx % 3) * 0.01, 3),
            "relay_status": "ON",
            "scenario": "normal",
        }
        _, status_code = ingest_telemetry(payload)
        if status_code == 201:
            inserted += 1

    return {"device_id": device_id, "samples_inserted": inserted, "source": "simulator"}
