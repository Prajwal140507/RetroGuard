"""Telemetry ingestion, device monitoring, history, energy, health, AI insights, and report routes."""

import csv
from datetime import datetime, timedelta, timezone
import io
import json
from flask import Blueprint, Response, current_app, jsonify, request
from sqlalchemy import func

from app.analytics.ai_anomaly import (
    clear_model_cache,
    get_model_metadata,
    train_and_save_model,
)
from app.analytics.energy_engine import build_energy_summary
from app.analytics.health_engine import evaluate_device_health, get_health_history
from app.extensions import db, limiter
from app.models import (
    AiAnomalyRecord,
    Alert,
    AppSetting,
    Device,
    DeviceStatusHistory,
    SensorReading,
    SimulatorState,
    ensure_utc,
)
from app.services.alert_service import check_and_record_device_offline
from app.services.auth_service import (
    require_device_auth,
    require_device_or_operator_read,
    require_operator_auth,
    require_read_auth,
)
from app.services.relay_command_service import (
    acknowledge_hardware_relay_command,
    checkout_pending_command_for_hardware,
    enqueue_hardware_relay_dry_run,
    enqueue_hardware_relay_physical_command,
    is_hardware_device_id,
    list_hardware_relay_commands,
)
from app.services.report_service import generate_pdf_report
from app.services.telemetry_service import ingest_telemetry
from app.validation.telemetry_schema import TelemetrySchemaError, parse_utc_timestamp

telemetry_bp = Blueprint("telemetry", __name__, url_prefix="/api/v1")


def _get_device_or_404(device_id: str) -> tuple[Device, AppSetting] | tuple[None, None]:
    device = db.session.get(Device, device_id)
    if device is None:
        return None, None
    settings = AppSetting.query.filter_by(device_id=device_id).first()
    if settings is None:
        settings = AppSetting(device_id=device_id, appliance_name=device.name)
        db.session.add(settings)
        db.session.commit()
    return device, settings


def _normalize_source_filter(raw: str | None) -> str | None:
    if not raw or raw.lower() == "all":
        return None
    if raw.lower() in {"simulator", "hardware"}:
        return raw.lower()
    return None


def _resolve_time_window(args) -> tuple[str, datetime | None, datetime | None]:
    range_mode = args.get("range", "recent").lower()
    now_utc = datetime.now(timezone.utc)
    start_dt = None
    end_dt = None

    if args.get("start"):
        start_dt = parse_utc_timestamp(args.get("start"))
    elif range_mode == "recent":
        start_dt = now_utc - timedelta(minutes=30)
    elif range_mode == "hourly":
        start_dt = now_utc - timedelta(hours=1)
    elif range_mode == "daily":
        start_dt = now_utc - timedelta(hours=24)

    if args.get("end"):
        end_dt = parse_utc_timestamp(args.get("end"))

    return range_mode, start_dt, end_dt


def _compute_channel_stats(device_id: str, source_filter: str | None, start_dt: datetime | None, end_dt: datetime | None) -> dict:
    valid_q = SensorReading.query.filter(
        SensorReading.device_id == device_id,
        SensorReading.data_quality != "invalid",
    )
    if source_filter:
        valid_q = valid_q.filter(SensorReading.source == source_filter)
    if start_dt is not None:
        valid_q = valid_q.filter(SensorReading.recorded_at >= start_dt)
    if end_dt is not None:
        valid_q = valid_q.filter(SensorReading.recorded_at <= end_dt)

    def _stats_for(col):
        row = valid_q.with_entities(
            func.min(col),
            func.max(col),
            func.avg(col),
            func.count(col),
        ).one()
        return {
            "min": round(float(row[0]), 4) if row[0] is not None else None,
            "max": round(float(row[1]), 4) if row[1] is not None else None,
            "avg": round(float(row[2]), 4) if row[2] is not None else None,
            "count": int(row[3] or 0),
        }

    return {
        "voltage": _stats_for(SensorReading.voltage),
        "current": _stats_for(SensorReading.current),
        "temperature": _stats_for(SensorReading.temperature),
        "vibration": _stats_for(SensorReading.vibration),
        "power_w": _stats_for(SensorReading.power_w),
    }


@telemetry_bp.post("/telemetry")
@require_device_auth
@limiter.limit("120 per minute")
def post_telemetry():
    """Ingest a telemetry JSON sample from the Virtual Arduino Simulator or future Arduino."""
    payload = request.get_json(silent=True)
    if payload is None:
        return (
            jsonify(
                {
                    "error": "INVALID_JSON",
                    "message": "Request body must be valid JSON with Content-Type: application/json.",
                }
            ),
            400,
        )

    try:
        result, status_code = ingest_telemetry(payload)
        return jsonify(result), status_code
    except TelemetrySchemaError as exc:
        return (
            jsonify(
                {
                    "error": "VALIDATION_ERROR",
                    "message": exc.message,
                    "details": exc.details,
                }
            ),
            400,
        )


@telemetry_bp.get("/devices")
@require_read_auth
def list_devices():
    """List registered devices with live connectivity state."""
    source_filter = _normalize_source_filter(request.args.get("source"))
    query = Device.query
    if source_filter:
        query = query.filter(Device.source_type == source_filter)

    devices = query.order_by(Device.created_at.asc()).all()
    payload = []
    for dev in devices:
        settings = AppSetting.query.filter_by(device_id=dev.id).first()
        is_online = check_and_record_device_offline(dev, settings) if settings else False
        payload.append(dev.to_dict(is_online=is_online))
    return jsonify({"devices": payload, "count": len(payload)}), 200


@telemetry_bp.get("/devices/<device_id>/status")
@require_read_auth
def get_device_status(device_id: str):
    """Get live device connectivity, relay state, operating state, and status history."""
    device, settings = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    is_online = check_and_record_device_offline(device, settings)
    now_utc = datetime.now(timezone.utc)
    last_seen = ensure_utc(device.last_seen_at)
    age_seconds = round((now_utc - last_seen).total_seconds(), 2) if last_seen else None

    history = (
        DeviceStatusHistory.query.filter_by(device_id=device_id)
        .order_by(DeviceStatusHistory.recorded_at.desc())
        .limit(25)
        .all()
    )

    return (
        jsonify(
            {
                "device": device.to_dict(is_online=is_online),
                "is_online": is_online,
                "seconds_since_last_seen": age_seconds,
                "offline_timeout_seconds": settings.offline_timeout_seconds,
                "physical_relay_control_enabled": current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"],
                "status_history": [h.to_dict() for h in history],
            }
        ),
        200,
    )


@telemetry_bp.get("/devices/<device_id>/latest")
@require_read_auth
def get_device_latest(device_id: str):
    """Get the most recent reading for a device, clearly flagging stale/offline readings."""
    device, settings = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    is_online = check_and_record_device_offline(device, settings)

    query = SensorReading.query.filter_by(device_id=device_id)
    if source_filter:
        query = query.filter_by(source=source_filter)

    latest = query.order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc()).first()
    if latest is None:
        return (
            jsonify(
                {
                    "device": device.to_dict(is_online=False),
                    "has_data": False,
                    "is_live": False,
                    "is_stale": True,
                    "reading": None,
                }
            ),
            200,
        )

    now_utc = datetime.now(timezone.utc)
    age_seconds = (now_utc - ensure_utc(latest.recorded_at)).total_seconds()
    is_stale = age_seconds > settings.offline_timeout_seconds

    return (
        jsonify(
            {
                "device": device.to_dict(is_online=is_online),
                "has_data": True,
                "is_live": is_online and not is_stale,
                "is_stale": is_stale,
                "age_seconds": round(age_seconds, 2),
                "reading": latest.to_dict(),
            }
        ),
        200,
    )


@telemetry_bp.get("/devices/<device_id>/live-snapshot")
@require_read_auth
@limiter.limit("360 per minute")
def get_device_live_snapshot(device_id: str):
    """Lightweight single-roundtrip endpoint for live readings, connectivity, simulator state, and alert count."""
    device, settings = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    is_online = check_and_record_device_offline(device, settings)
    now_utc = datetime.now(timezone.utc)
    last_seen = ensure_utc(device.last_seen_at)
    age_since_seen = round((now_utc - last_seen).total_seconds(), 2) if last_seen else None

    query = SensorReading.query.filter_by(device_id=device_id)
    if source_filter:
        query = query.filter_by(source=source_filter)
    latest = query.order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc()).first()

    if latest is None:
        latest_block = {
            "device": device.to_dict(is_online=False),
            "has_data": False,
            "is_live": False,
            "is_stale": True,
            "reading": None,
        }
    else:
        reading_age = (now_utc - ensure_utc(latest.recorded_at)).total_seconds()
        is_stale = reading_age > settings.offline_timeout_seconds
        latest_block = {
            "device": device.to_dict(is_online=is_online),
            "has_data": True,
            "is_live": is_online and not is_stale,
            "is_stale": is_stale,
            "age_seconds": round(reading_age, 2),
            "reading": latest.to_dict(),
        }

    sim_block = None
    if device.source_type == "simulator" and device.is_demo and source_filter != "hardware":
        sim = SimulatorState.query.filter_by(device_id=device_id).first()
        if sim is not None:
            sim_block = {
                "device_id": sim.device_id,
                "is_running": sim.is_running,
                "scenario": sim.scenario,
                "relay_status": sim.relay_status,
                "interval_seconds": sim.interval_seconds,
                "simulate_offline": sim.simulate_offline,
                "overrides": json.loads(sim.overrides_json) if sim.overrides_json else {},
                "target_mode": "simulator",
                "updated_at": ensure_utc(sim.updated_at).isoformat(),
            }

    unack_q = Alert.query.filter_by(device_id=device_id, status="active", acknowledged=False)
    if source_filter:
        unack_q = unack_q.filter(Alert.source == source_filter)

    hw_latest_cmd = None
    if device.source_type == "hardware" and not device.is_demo and is_hardware_device_id(device_id):
        cmd_body, _ = list_hardware_relay_commands(device_id, limit=1)
        hw_latest_cmd = cmd_body.get("latest_command")

    return (
        jsonify(
            {
                "device": device.to_dict(is_online=is_online),
                "is_online": is_online,
                "seconds_since_last_seen": age_since_seen,
                "offline_timeout_seconds": settings.offline_timeout_seconds,
                "physical_relay_control_enabled": current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"],
                "latest": latest_block,
                "simulator": sim_block,
                "hardware_relay_command": hw_latest_cmd,
                "unacknowledged_active_count": unack_q.count(),
                "server_time_utc": now_utc.isoformat(),
            }
        ),
        200,
    )


@telemetry_bp.get("/devices/<device_id>/history")
@require_read_auth
def get_device_history(device_id: str):
    """Get time-filtered, paginated historical readings plus min/max/avg summary statistics."""
    device, _ = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    include_invalid = request.args.get("include_invalid", "true").lower() == "true"
    limit = min(max(int(request.args.get("limit", 200)), 1), 1000)
    offset = max(int(request.args.get("offset", 0)), 0)

    try:
        range_mode, start_dt, end_dt = _resolve_time_window(request.args)
    except TelemetrySchemaError as exc:
        return jsonify({"error": "VALIDATION_ERROR", "message": exc.message}), 400

    query = SensorReading.query.filter(SensorReading.device_id == device_id)
    if source_filter:
        query = query.filter(SensorReading.source == source_filter)
    if not include_invalid:
        query = query.filter(SensorReading.data_quality == "valid")
    if start_dt is not None:
        query = query.filter(SensorReading.recorded_at >= start_dt)
    if end_dt is not None:
        query = query.filter(SensorReading.recorded_at <= end_dt)

    total_count = query.count()
    readings_desc = (
        query.order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    readings = list(reversed(readings_desc))
    stats = _compute_channel_stats(device_id, source_filter, start_dt, end_dt)

    return (
        jsonify(
            {
                "device_id": device_id,
                "range": range_mode,
                "source_filter": source_filter or "all",
                "count": len(readings),
                "total_count": total_count,
                "offset": offset,
                "limit": limit,
                "has_more": (offset + len(readings)) < total_count,
                "stats": stats,
                "readings": [r.to_dict() for r in readings],
            }
        ),
        200,
    )


@telemetry_bp.get("/devices/<device_id>/health")
@require_read_auth
def get_device_health(device_id: str):
    """Return explainable health score, score factors, advisories, trends, and score history."""
    device, settings = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    window = int(request.args.get("window", 20))
    check_and_record_device_offline(device, settings)
    health_summary = evaluate_device_health(
        device=device,
        settings=settings,
        source=source_filter,
        persist_record=False,
        observation_window=window,
    )
    health_summary["health_history"] = get_health_history(device_id=device_id, source=source_filter, limit=40)
    return jsonify(health_summary), 200


@telemetry_bp.get("/devices/<device_id>/ai-insights")
@require_read_auth
def get_device_ai_insights(device_id: str):
    """Return experimental Isolation Forest status, latest inference, deviations, and history."""
    device, _ = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    limit = min(max(int(request.args.get("limit", 40)), 1), 200)

    q = AiAnomalyRecord.query.filter_by(device_id=device_id)
    if source_filter:
        q = q.filter_by(source=source_filter)
    rows_desc = q.order_by(AiAnomalyRecord.evaluated_at.desc(), AiAnomalyRecord.id.desc()).limit(limit).all()
    history = [r.to_dict() for r in reversed(rows_desc)]
    latest = history[-1] if history else None
    anomaly_count = sum(1 for r in history if r["is_anomaly"])

    return (
        jsonify(
            {
                "device_id": device_id,
                "source_filter": source_filter or "all",
                "model_metadata": get_model_metadata(),
                "latest_inference": latest,
                "recent_history": history,
                "recent_anomaly_count": anomaly_count,
            }
        ),
        200,
    )


@telemetry_bp.post("/ai/retrain")
@require_operator_auth
def retrain_ai_model():
    """Retrain the experimental Isolation Forest model on reproducible simulated data."""
    train_and_save_model()
    clear_model_cache()
    metadata = get_model_metadata()
    return jsonify({"status": "retrained", "model_metadata": metadata}), 200


@telemetry_bp.get("/devices/<device_id>/energy")
@require_read_auth
def get_device_energy(device_id: str):
    """Return instantaneous power, integrated Wh/kWh, INR costs, custom range, and projections."""
    device, settings = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    custom_start = None
    custom_end = None
    try:
        if request.args.get("start"):
            custom_start = parse_utc_timestamp(request.args.get("start"))
        if request.args.get("end"):
            custom_end = parse_utc_timestamp(request.args.get("end"))
    except TelemetrySchemaError as exc:
        return jsonify({"error": "VALIDATION_ERROR", "message": exc.message}), 400

    summary = build_energy_summary(
        device_id=device_id,
        tariff_inr_per_kwh=settings.tariff_inr_per_kwh,
        timezone_name=settings.timezone,
        source=source_filter,
        custom_start=custom_start,
        custom_end=custom_end,
    )
    return jsonify(summary), 200


@telemetry_bp.get("/devices/<device_id>/export")
@require_read_auth
def export_device_history_csv(device_id: str):
    """Export stored sensor readings as a CSV report with units and data-source labels."""
    device, _ = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    try:
        range_mode, start_dt, end_dt = _resolve_time_window({**request.args, "range": request.args.get("range", "all")})
    except TelemetrySchemaError as exc:
        return jsonify({"error": "VALIDATION_ERROR", "message": exc.message}), 400

    query = SensorReading.query.filter_by(device_id=device_id)
    if source_filter:
        query = query.filter_by(source=source_filter)
    if range_mode != "all" and start_dt is not None:
        query = query.filter(SensorReading.recorded_at >= start_dt)
    if end_dt is not None:
        query = query.filter(SensorReading.recorded_at <= end_dt)

    readings = query.order_by(SensorReading.recorded_at.asc()).limit(5000).all()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "device_id",
            "appliance_name",
            "sample_id",
            "data_source",
            "is_demo_data",
            "timestamp_utc",
            "voltage_V",
            "current_A",
            "temperature_C",
            "vibration_g_rms",
            "power_W",
            "relay_status",
            "operating_status",
            "data_quality",
            "quality_notes",
        ]
    )
    for r in readings:
        writer.writerow(
            [
                r.device_id,
                device.name,
                r.sample_id,
                r.source,
                "DEMO" if r.is_demo else "HARDWARE",
                ensure_utc(r.recorded_at).isoformat(),
                r.voltage if r.voltage is not None else "",
                r.current if r.current is not None else "",
                r.temperature if r.temperature is not None else "",
                r.vibration if r.vibration is not None else "",
                r.power_w if r.power_w is not None else "",
                r.relay_status,
                r.operating_status,
                r.data_quality,
                r.quality_notes or "",
            ]
        )

    return Response(
        buffer.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={device_id}-telemetry-report.csv"},
    )


@telemetry_bp.get("/devices/<device_id>/report.pdf")
@require_read_auth
def export_device_report_pdf(device_id: str):
    """Generate and download a formatted PDF report containing charts, health, AI, energy, and alerts."""
    device, settings = _get_device_or_404(device_id)
    if device is None:
        return jsonify({"error": "NOT_FOUND", "message": f"Device '{device_id}' not found."}), 404

    source_filter = _normalize_source_filter(request.args.get("source"))
    try:
        range_mode, start_dt, end_dt = _resolve_time_window({**request.args, "range": request.args.get("range", "daily")})
    except TelemetrySchemaError as exc:
        return jsonify({"error": "VALIDATION_ERROR", "message": exc.message}), 400

    readings_q = SensorReading.query.filter_by(device_id=device_id)
    if source_filter:
        readings_q = readings_q.filter_by(source=source_filter)
    if range_mode != "all" and start_dt is not None:
        readings_q = readings_q.filter(SensorReading.recorded_at >= start_dt)
    if end_dt is not None:
        readings_q = readings_q.filter(SensorReading.recorded_at <= end_dt)
    readings = readings_q.order_by(SensorReading.recorded_at.asc()).limit(500).all()

    stats = _compute_channel_stats(device_id, source_filter, start_dt if range_mode != "all" else None, end_dt)
    energy_summary = build_energy_summary(
        device_id=device_id,
        tariff_inr_per_kwh=settings.tariff_inr_per_kwh,
        timezone_name=settings.timezone,
        source=source_filter,
        custom_start=start_dt if request.args.get("start") else None,
        custom_end=end_dt if request.args.get("end") else None,
    )
    check_and_record_device_offline(device, settings)
    health_summary = evaluate_device_health(device=device, settings=settings, source=source_filter, persist_record=False)
    ai_metadata = get_model_metadata()

    ai_q = AiAnomalyRecord.query.filter_by(device_id=device_id)
    if source_filter:
        ai_q = ai_q.filter_by(source=source_filter)
    ai_history = [r.to_dict() for r in reversed(ai_q.order_by(AiAnomalyRecord.evaluated_at.desc()).limit(40).all())]

    alerts_q = Alert.query.filter_by(device_id=device_id)
    if source_filter:
        alerts_q = alerts_q.filter_by(source=source_filter)
    alerts = alerts_q.order_by(Alert.last_triggered_at.desc()).limit(25).all()

    period_label = (
        f"{start_dt.strftime('%Y-%m-%d %H:%M')} to {end_dt.strftime('%Y-%m-%d %H:%M')} UTC"
        if start_dt and end_dt
        else f"Range: {range_mode.upper()}"
    )

    pdf_bytes = generate_pdf_report(
        device=device,
        settings=settings,
        stats=stats,
        readings=readings,
        energy_summary=energy_summary,
        health_summary=health_summary,
        ai_metadata=ai_metadata,
        ai_history=ai_history,
        alerts=alerts,
        period_label=period_label,
        source_filter=source_filter or "all",
    )

    return Response(
        pdf_bytes,
        mimetype="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={device_id}-retroguard-report.pdf"},
    )


@telemetry_bp.post("/devices/<device_id>/relay")
@require_operator_auth
def physical_relay_control_endpoint(device_id: str):
    """Physical relay control API — locked behind ALLOW_PHYSICAL_RELAY_CONTROL until safety sign-off."""
    if not current_app.config.get("ALLOW_PHYSICAL_RELAY_CONTROL", False):
        return (
            jsonify(
                {
                    "error": "PHYSICAL_CONTROL_DISABLED",
                    "device_id": device_id,
                    "message": (
                        "Remote physical relay control is disabled during software development. "
                        "Use /api/v1/simulator/control for demonstration state changes. "
                        "Physical actuation requires separate hardware validation and instructor approval."
                    ),
                }
            ),
            403,
        )

    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "VALIDATION_ERROR", "message": "JSON object required."}), 400

    from flask import g

    resp, code = enqueue_hardware_relay_physical_command(
        device_id=device_id,
        desired_state=body.get("desired_state") or body.get("relay_status") or "",
        requested_by=getattr(g, "current_operator", "operator"),
        client_request_id=body.get("client_request_id"),
        ttl_seconds=body.get("ttl_seconds", 15),
        emergency_stop=bool(body.get("emergency_stop", False)),
    )
    return jsonify(resp), code


@telemetry_bp.post("/devices/<device_id>/relay/dry-run")
@require_operator_auth
def enqueue_hardware_relay_dry_run_route(device_id: str):
    """Queue an authenticated non-actuating dry-run ON/OFF command for Hardware Mode."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "VALIDATION_ERROR", "message": "JSON object required."}), 400

    from flask import g

    resp, code = enqueue_hardware_relay_dry_run(
        device_id=device_id,
        desired_state=body.get("desired_state") or body.get("relay_status") or "",
        requested_by=getattr(g, "current_operator", "operator"),
        client_request_id=body.get("client_request_id"),
        ttl_seconds=body.get("ttl_seconds", 20),
    )
    return jsonify(resp), code


@telemetry_bp.get("/devices/<device_id>/relay/commands")
@require_device_or_operator_read
def list_hardware_relay_commands_route(device_id: str):
    """List recent hardware relay commands (requested/delivered/acknowledged/expired)."""
    limit = request.args.get("limit", 20)
    resp, code = list_hardware_relay_commands(device_id, limit=limit)
    return jsonify(resp), code


@telemetry_bp.get("/devices/<device_id>/relay/command")
@require_device_auth
def fetch_pending_hardware_relay_command_route(device_id: str):
    """Device-authenticated lightweight endpoint returning the active pending command if any."""
    if not is_hardware_device_id(device_id):
        return (
            jsonify(
                {
                    "error": "SIMULATOR_HARDWARE_ISOLATION",
                    "device_id": device_id,
                    "message": "Simulator devices cannot poll hardware relay commands.",
                }
            ),
            403,
        )
    pending = checkout_pending_command_for_hardware(device_id)
    return (
        jsonify(
            {
                "device_id": device_id,
                "physical_relay_control_enabled": bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]),
                "pending_command": pending,
            }
        ),
        200,
    )


@telemetry_bp.post("/devices/<device_id>/relay/ack")
@require_device_auth
def acknowledge_hardware_relay_command_route(device_id: str):
    """Receive device acknowledgement for a pending hardware relay command."""
    body = request.get_json(silent=True)
    resp, code = acknowledge_hardware_relay_command(device_id, body)
    return jsonify(resp), code
