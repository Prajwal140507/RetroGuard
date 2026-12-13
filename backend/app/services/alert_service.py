"""Alert evaluation, deduplication, resolution, frequency analysis, and offline detection."""

from datetime import datetime, timezone
from sqlalchemy import func

from app.extensions import db
from app.models import Alert, AppSetting, Device, DeviceStatusHistory, SensorReading, ensure_utc


def _upsert_dedup_alert(
    *,
    device_id: str,
    source: str,
    is_demo: bool,
    alert_type: str,
    title: str,
    description: str,
    severity: str,
    recorded_value: float | None,
    unit: str | None,
    threshold_value: float | None,
    triggered_at: datetime,
) -> Alert:
    dedup_key = f"{device_id}:{alert_type}:{source}"
    existing = Alert.query.filter_by(dedup_key=dedup_key, status="active").first()

    if existing:
        existing.occurrence_count += 1
        existing.last_triggered_at = triggered_at
        existing.description = description
        existing.recorded_value = recorded_value
        existing.threshold_value = threshold_value
        if severity == "critical" or existing.severity == "info":
            existing.severity = severity
        return existing

    alert = Alert(
        device_id=device_id,
        source=source,
        is_demo=is_demo,
        alert_type=alert_type,
        dedup_key=dedup_key,
        title=title,
        description=description,
        severity=severity,
        recorded_value=recorded_value,
        unit=unit,
        threshold_value=threshold_value,
        status="active",
        occurrence_count=1,
        first_triggered_at=triggered_at,
        last_triggered_at=triggered_at,
    )
    db.session.add(alert)
    return alert


def _resolve_alert(device_id: str, source: str, alert_type: str, resolved_at: datetime) -> list[Alert]:
    dedup_key = f"{device_id}:{alert_type}:{source}"
    active_alerts = Alert.query.filter_by(dedup_key=dedup_key, status="active").all()
    for alert in active_alerts:
        alert.status = "resolved"
        alert.resolved_at = resolved_at
    return active_alerts


def evaluate_alerts_for_reading(
    reading: SensorReading,
    settings: AppSetting,
    health_summary: dict | None = None,
    ai_result: dict | None = None,
) -> list[Alert]:
    """Evaluate threshold, sensor failure, AI anomaly, and advisory alerts with deduplication."""
    if not settings.notifications_enabled:
        return []

    ts = ensure_utc(reading.recorded_at)
    triggered: list[Alert] = []

    # Device just sent data -> resolve any active offline alert
    _resolve_alert(reading.device_id, reading.source, "device_offline", ts)

    # Sensor missing or invalid check
    if reading.data_quality in {"partial", "invalid"}:
        triggered.append(
            _upsert_dedup_alert(
                device_id=reading.device_id,
                source=reading.source,
                is_demo=reading.is_demo,
                alert_type="sensor_failure",
                title="Sensor Data Quality Issue",
                description=reading.quality_notes or "Missing or out-of-range sensor reading received.",
                severity="warning" if reading.data_quality == "partial" else "critical",
                recorded_value=None,
                unit=None,
                threshold_value=None,
                triggered_at=ts,
            )
        )
        return triggered

    _resolve_alert(reading.device_id, reading.source, "sensor_failure", ts)

    # Voltage checks
    if reading.voltage is not None:
        if reading.voltage > settings.overvoltage_v:
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="overvoltage",
                    title="Overvoltage Detected",
                    description=f"Supply voltage {reading.voltage:.2f} V exceeded demonstration threshold {settings.overvoltage_v:.2f} V.",
                    severity="critical",
                    recorded_value=reading.voltage,
                    unit="V",
                    threshold_value=settings.overvoltage_v,
                    triggered_at=ts,
                )
            )
            _resolve_alert(reading.device_id, reading.source, "undervoltage", ts)
        elif reading.relay_status == "ON" and reading.voltage < settings.undervoltage_v:
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="undervoltage",
                    title="Undervoltage Detected",
                    description=f"Supply voltage {reading.voltage:.2f} V dropped below demonstration threshold {settings.undervoltage_v:.2f} V.",
                    severity="warning",
                    recorded_value=reading.voltage,
                    unit="V",
                    threshold_value=settings.undervoltage_v,
                    triggered_at=ts,
                )
            )
            _resolve_alert(reading.device_id, reading.source, "overvoltage", ts)
        else:
            _resolve_alert(reading.device_id, reading.source, "overvoltage", ts)
            _resolve_alert(reading.device_id, reading.source, "undervoltage", ts)

    # Current checks
    if reading.current is not None:
        if reading.current > settings.overcurrent_a:
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="overcurrent",
                    title="Overcurrent Detected",
                    description=f"Current draw {reading.current:.2f} A exceeded demonstration threshold {settings.overcurrent_a:.2f} A.",
                    severity="critical",
                    recorded_value=reading.current,
                    unit="A",
                    threshold_value=settings.overcurrent_a,
                    triggered_at=ts,
                )
            )
        else:
            _resolve_alert(reading.device_id, reading.source, "overcurrent", ts)

    # Temperature checks
    if reading.temperature is not None:
        if reading.temperature > settings.overtemperature_c:
            severity = "critical" if reading.temperature >= settings.overtemperature_c + 10.0 else "warning"
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="overheating",
                    title="Overheating Warning",
                    description=f"Temperature {reading.temperature:.1f} °C exceeded demonstration threshold {settings.overtemperature_c:.1f} °C.",
                    severity=severity,
                    recorded_value=reading.temperature,
                    unit="°C",
                    threshold_value=settings.overtemperature_c,
                    triggered_at=ts,
                )
            )
        else:
            _resolve_alert(reading.device_id, reading.source, "overheating", ts)

    # Dynamic vibration checks
    if reading.vibration is not None:
        if reading.vibration >= settings.vibration_critical_g:
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="abnormal_vibration",
                    title="Critical Vibration Level",
                    description=f"Dynamic vibration {reading.vibration:.3f} g RMS exceeded critical demonstration threshold {settings.vibration_critical_g:.2f} g.",
                    severity="critical",
                    recorded_value=reading.vibration,
                    unit="g",
                    threshold_value=settings.vibration_critical_g,
                    triggered_at=ts,
                )
            )
        elif reading.vibration >= settings.vibration_warning_g:
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="abnormal_vibration",
                    title="Elevated Vibration Detected",
                    description=f"Dynamic vibration {reading.vibration:.3f} g RMS exceeded warning demonstration threshold {settings.vibration_warning_g:.2f} g.",
                    severity="warning",
                    recorded_value=reading.vibration,
                    unit="g",
                    threshold_value=settings.vibration_warning_g,
                    triggered_at=ts,
                )
            )
        else:
            _resolve_alert(reading.device_id, reading.source, "abnormal_vibration", ts)

    # Experimental AI anomaly alert (active for simulator; informational-only for hardware
    # until hardware-specific baselines and evaluation data are validated)
    if ai_result and ai_result.get("available"):
        if reading.is_demo and ai_result.get("is_anomaly"):
            score = ai_result.get("anomaly_score")
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="ai_anomaly",
                    title="AI-Detected Unusual Behaviour",
                    description=ai_result.get("explanation") or "Isolation Forest flagged unusual telemetry pattern.",
                    severity="warning" if (score or 0) < 75 else "critical",
                    recorded_value=score,
                    unit="score",
                    threshold_value=30.0,
                    triggered_at=ts,
                )
            )
        else:
            _resolve_alert(reading.device_id, reading.source, "ai_anomaly", ts)

    # Maintenance advisory when health drops below 80
    if health_summary and health_summary.get("health_score") is not None:
        if health_summary["health_score"] < 80.0 and health_summary["recommendations"]:
            triggered.append(
                _upsert_dedup_alert(
                    device_id=reading.device_id,
                    source=reading.source,
                    is_demo=reading.is_demo,
                    alert_type="maintenance_advisory",
                    title="Maintenance Advisory",
                    description=health_summary["recommendations"][0],
                    severity="info" if health_summary["health_score"] >= 60.0 else "warning",
                    recorded_value=health_summary["health_score"],
                    unit="score",
                    threshold_value=80.0,
                    triggered_at=ts,
                )
            )
        elif health_summary["health_score"] >= 85.0:
            _resolve_alert(reading.device_id, reading.source, "maintenance_advisory", ts)

    return triggered


def build_alert_frequency_summary(device_id: str | None = None, source: str | None = None) -> dict:
    """Aggregate alert counts and total deduplicated occurrences by type and severity."""
    q = db.session.query(
        Alert.alert_type,
        Alert.severity,
        func.count(Alert.id),
        func.coalesce(func.sum(Alert.occurrence_count), 0),
    )
    if device_id:
        q = q.filter(Alert.device_id == device_id)
    if source:
        q = q.filter(Alert.source == source)

    rows = q.group_by(Alert.alert_type, Alert.severity).all()

    by_type: dict[str, dict] = {}
    by_severity: dict[str, int] = {"info": 0, "warning": 0, "critical": 0}
    for alert_type, severity, unique_cnt, occ_cnt in rows:
        if alert_type not in by_type:
            by_type[alert_type] = {"alert_type": alert_type, "unique_alerts": 0, "total_occurrences": 0}
        by_type[alert_type]["unique_alerts"] += int(unique_cnt)
        by_type[alert_type]["total_occurrences"] += int(occ_cnt)
        by_severity[severity] = by_severity.get(severity, 0) + int(unique_cnt)

    return {
        "by_type": sorted(by_type.values(), key=lambda x: x["total_occurrences"], reverse=True),
        "by_severity": by_severity,
    }


def check_and_record_device_offline(device: Device, settings: AppSetting) -> bool:
    """Return True if device is online; otherwise ensure offline status & deduplicated alert."""
    now_utc = datetime.now(timezone.utc)
    last_seen = ensure_utc(device.last_seen_at)
    is_online = (
        last_seen is not None
        and (now_utc - last_seen).total_seconds() <= settings.offline_timeout_seconds
    )

    if not is_online and last_seen is not None and device.last_operating_status != "OFFLINE":
        device.last_operating_status = "OFFLINE"
        device.last_health_status = "device_offline"
        db.session.add(
            DeviceStatusHistory(
                device_id=device.id,
                source=device.source_type,
                is_demo=device.is_demo,
                connectivity_status="offline",
                operating_status="OFFLINE",
                relay_status=device.last_relay_status,
                reason=f"No telemetry received for more than {settings.offline_timeout_seconds} seconds.",
                recorded_at=now_utc,
            )
        )
        if settings.notifications_enabled:
            elapsed = round((now_utc - last_seen).total_seconds(), 1)
            _upsert_dedup_alert(
                device_id=device.id,
                source=device.source_type,
                is_demo=device.is_demo,
                alert_type="device_offline",
                title="Device Offline",
                description=f"No telemetry received from {device.name} for {elapsed} s (timeout {settings.offline_timeout_seconds} s).",
                severity="critical",
                recorded_value=elapsed,
                unit="s",
                threshold_value=float(settings.offline_timeout_seconds),
                triggered_at=now_utc,
            )
        db.session.commit()

    return is_online
