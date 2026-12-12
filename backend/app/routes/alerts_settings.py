"""Alert notification centre and configurable demonstration settings routes."""

from datetime import datetime, timezone
from flask import Blueprint, current_app, g, jsonify, request

from app.extensions import db
from app.models import Alert, AppSetting, Device
from app.services.alert_service import build_alert_frequency_summary
from app.services.auth_service import require_operator_auth, require_read_auth
from app.services.telemetry_service import get_or_create_device_and_settings

alerts_settings_bp = Blueprint("alerts_settings", __name__, url_prefix="/api/v1")


@alerts_settings_bp.get("/alerts")
@require_read_auth
def list_alerts():
    """List alerts filtered by device, status (active/resolved/all), severity, or source."""
    device_id = request.args.get("device_id")
    status = request.args.get("status", "all").lower()
    severity = request.args.get("severity")
    source = request.args.get("source")
    limit = min(max(int(request.args.get("limit", 100)), 1), 500)

    query = Alert.query
    if device_id:
        query = query.filter(Alert.device_id == device_id)
    if status in {"active", "resolved"}:
        query = query.filter(Alert.status == status)
    if severity in {"info", "warning", "critical"}:
        query = query.filter(Alert.severity == severity)
    if source in {"simulator", "hardware"}:
        query = query.filter(Alert.source == source)

    alerts = query.order_by(Alert.last_triggered_at.desc(), Alert.id.desc()).limit(limit).all()
    unack_query = Alert.query.filter_by(status="active", acknowledged=False)
    if device_id:
        unack_query = unack_query.filter(Alert.device_id == device_id)
    if source in {"simulator", "hardware"}:
        unack_query = unack_query.filter(Alert.source == source)
    unacknowledged_active = unack_query.count()
    frequency = build_alert_frequency_summary(device_id=device_id, source=source)

    return (
        jsonify(
            {
                "alerts": [a.to_dict() for a in alerts],
                "count": len(alerts),
                "unacknowledged_active_count": unacknowledged_active,
                "frequency": frequency,
            }
        ),
        200,
    )


@alerts_settings_bp.post("/alerts/<int:alert_id>/acknowledge")
@require_operator_auth
def acknowledge_alert(alert_id: int):
    """Acknowledge an alert as an authenticated operator."""
    alert = db.session.get(Alert, alert_id)
    if alert is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Alert {alert_id} not found."}), 404

    alert.acknowledged = True
    alert.acknowledged_at = datetime.now(timezone.utc)
    alert.acknowledged_by = getattr(g, "current_operator", "operator")
    db.session.commit()

    return jsonify({"status": "acknowledged", "alert": alert.to_dict()}), 200


@alerts_settings_bp.get("/settings")
@require_read_auth
def get_settings():
    """Retrieve public configuration and demonstration thresholds for a device."""
    device_id = request.args.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])
    _, settings = get_or_create_device_and_settings(device_id=device_id, source=None)
    db.session.commit()

    data = settings.to_dict()
    data["application_version"] = current_app.config["APP_VERSION"]
    data["physical_relay_control_enabled"] = current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]
    data["institution"] = "The National Institute of Engineering (NIE), Mysuru"
    return jsonify(data), 200


@alerts_settings_bp.put("/settings")
@require_operator_auth
def update_settings():
    """Update tariff, demonstration thresholds, and UI preferences (protected)."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "VALIDATION_ERROR", "message": "JSON object required."}), 400

    device_id = str(body.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])).strip()
    device, settings = get_or_create_device_and_settings(device_id=device_id, source=None)

    try:
        if "appliance_name" in body:
            name = str(body["appliance_name"]).strip()
            if not name:
                raise ValueError("appliance_name cannot be empty.")
            settings.appliance_name = name[:120]
            device.name = settings.appliance_name

        if "tariff_inr_per_kwh" in body:
            tariff = float(body["tariff_inr_per_kwh"])
            if tariff <= 0 or tariff > 100:
                raise ValueError("tariff_inr_per_kwh must be between 0 and 100 INR/kWh.")
            settings.tariff_inr_per_kwh = round(tariff, 2)
            device.tariff_inr_per_kwh = settings.tariff_inr_per_kwh

        thresholds = body.get("thresholds", {})
        if isinstance(thresholds, dict):
            numeric_fields = {
                "overvoltage_v": (0.5, 500.0),
                "undervoltage_v": (0.0, 490.0),
                "overcurrent_a": (0.05, 100.0),
                "overtemperature_c": (10.0, 200.0),
                "vibration_warning_g": (0.01, 20.0),
                "vibration_critical_g": (0.02, 20.0),
                "idle_current_threshold_a": (0.0, 10.0),
            }
            for field, (lo, hi) in numeric_fields.items():
                if field in thresholds:
                    val = float(thresholds[field])
                    if val < lo or val > hi:
                        raise ValueError(f"Threshold '{field}' must be between {lo} and {hi}.")
                    setattr(settings, field, val)

            if settings.undervoltage_v >= settings.overvoltage_v:
                raise ValueError("undervoltage_v must be less than overvoltage_v.")
            if settings.vibration_warning_g >= settings.vibration_critical_g:
                raise ValueError("vibration_warning_g must be less than vibration_critical_g.")

        if "offline_timeout_seconds" in body:
            timeout_s = int(body["offline_timeout_seconds"])
            if timeout_s < 5 or timeout_s > 600:
                raise ValueError("offline_timeout_seconds must be between 5 and 600.")
            settings.offline_timeout_seconds = timeout_s
            device.offline_timeout_seconds = timeout_s

        if "data_refresh_interval_ms" in body:
            refresh_ms = int(body["data_refresh_interval_ms"])
            if refresh_ms < 500 or refresh_ms > 60000:
                raise ValueError("data_refresh_interval_ms must be between 500 and 60000.")
            settings.data_refresh_interval_ms = refresh_ms

        for bool_field in ("notifications_enabled", "reduced_motion", "demo_mode"):
            if bool_field in body:
                if not isinstance(body[bool_field], bool):
                    raise ValueError(f"Field '{bool_field}' must be boolean.")
                setattr(settings, bool_field, body[bool_field])

        if "timezone" in body:
            tz = str(body["timezone"]).strip()
            if not tz:
                raise ValueError("timezone cannot be empty.")
            settings.timezone = tz[:64]

    except (TypeError, ValueError) as exc:
        db.session.rollback()
        return jsonify({"error": "VALIDATION_ERROR", "message": str(exc)}), 400

    db.session.commit()
    data = settings.to_dict()
    data["application_version"] = current_app.config["APP_VERSION"]
    return jsonify({"status": "updated", "settings": data}), 200
