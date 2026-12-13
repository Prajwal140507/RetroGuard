"""Explainable rule-, stability-, and trend-based appliance health & advisory engine.

Note: RetroGuard evaluates threshold breaches, voltage stability, persistent
abnormalities, historical operating patterns, linear trends, and sensor data quality.
The score is an explainable indicator and does NOT represent a scientifically
validated probability of appliance failure or remaining lifespan.
"""

from datetime import datetime, timezone
import json
import math
from app.extensions import db
from app.models import (
    AppSetting,
    ApplianceHealthRecord,
    Device,
    SensorReading,
    ensure_utc,
)

STATUS_LABELS = {
    "normal": "Healthy",
    "attention_required": "Attention required",
    "critical": "Critical condition",
    "insufficient_data": "Insufficient data",
    "device_offline": "Device offline",
}


def _compute_slope_per_minute(points: list[tuple[datetime, float | None]]) -> float | None:
    """Simple least-squares slope in units per minute over valid samples."""
    valid = [(ts, val) for ts, val in points if val is not None]
    if len(valid) < 3:
        return None
    t0 = valid[0][0]
    xs = [(ts - t0).total_seconds() / 60.0 for ts, _ in valid]
    ys = [val for _, val in valid]
    if max(xs) - min(xs) < 0.05:
        return 0.0
    mean_x = sum(xs) / len(xs)
    mean_y = sum(ys) / len(ys)
    denom = sum((x - mean_x) ** 2 for x in xs)
    if denom == 0:
        return 0.0
    slope = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys)) / denom
    return round(slope, 4)


def _compute_std_dev(values: list[float]) -> float | None:
    if len(values) < 3:
        return None
    mean = sum(values) / len(values)
    variance = sum((v - mean) ** 2 for v in values) / len(values)
    return round(math.sqrt(variance), 4)


def _trend_label(
    slope: float | None,
    positive_threshold: float,
    negative_threshold: float,
    labels: tuple[str, str, str],
) -> str:
    if slope is None:
        return "insufficient_data"
    if slope >= positive_threshold:
        return labels[0]
    if slope <= negative_threshold:
        return labels[2]
    return labels[1]


def evaluate_device_health(
    device: Device,
    settings: AppSetting,
    source: str | None = None,
    persist_record: bool = False,
    observation_window: int = 20,
) -> dict:
    """Compute an explainable 0-100 health score, contributing factors, and advisories."""
    now_utc = datetime.now(timezone.utc)
    last_seen = ensure_utc(device.last_seen_at)
    is_online = (
        last_seen is not None
        and (now_utc - last_seen).total_seconds() <= settings.offline_timeout_seconds
    )

    window_size = max(5, min(int(observation_window), 100))
    readings_q = SensorReading.query.filter(SensorReading.device_id == device.id)
    if source:
        readings_q = readings_q.filter(SensorReading.source == source)
    recent_desc = (
        readings_q.order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc())
        .limit(window_size)
        .all()
    )

    if not is_online:
        result = {
            "device_id": device.id,
            "source": source or device.source_type,
            "is_demo": device.is_demo,
            "evaluated_at": now_utc.isoformat(),
            "observation_window": window_size,
            "health_score": None,
            "health_status": "device_offline",
            "health_label": STATUS_LABELS["device_offline"],
            "score_disclaimer": "Explainable demonstration indicator; not a scientifically validated probability of failure.",
            "reasons": [
                f"Device has not reported telemetry within the {settings.offline_timeout_seconds} s connectivity timeout."
            ],
            "recommendations": [
                "Verify device power supply, network connectivity, or simulator execution state."
            ],
            "score_factors": [
                {
                    "factor": "Device Connectivity",
                    "deduction": 0,
                    "status": "offline",
                    "detail": f"Offline (> {settings.offline_timeout_seconds} s since last frame).",
                }
            ],
            "advisories": [
                {
                    "title": "Restore Device Communication",
                    "category": "connectivity",
                    "severity": "critical",
                    "reason": f"No telemetry received within {settings.offline_timeout_seconds} seconds.",
                    "recommendation": "Check power supply, Wi-Fi/gateway status, or Virtual Arduino simulator process.",
                    "observation_period": f"Timeout {settings.offline_timeout_seconds}s",
                    "supporting_readings": "No live frames",
                }
            ],
            "metrics": {
                "sample_count": len(recent_desc),
                "valid_ratio": 0.0,
                "data_quality_status": "offline",
                "trends": {},
                "persistent_abnormalities": [],
                "voltage_stability": {"std_dev_v": None, "status": "offline"},
                "operating_pattern": {"running_ratio": 0.0, "standby_ratio": 0.0, "fault_ratio": 0.0},
            },
        }
        if persist_record:
            _save_health_snapshot(device, result)
        return result

    valid_recent = [r for r in recent_desc if r.data_quality == "valid"]
    total_count = len(recent_desc)
    valid_ratio = round(len(valid_recent) / total_count, 3) if total_count > 0 else 0.0

    if len(valid_recent) < 3:
        advisories = []
        if total_count > 0 and valid_ratio < 0.7:
            advisories.append(
                {
                    "title": "Check Sensor Communication & Wiring",
                    "category": "sensor_quality",
                    "severity": "warning",
                    "reason": f"{total_count - len(valid_recent)} of {total_count} recent frames contained missing or invalid readings.",
                    "recommendation": "Inspect sensor connections and verify valid telemetry channels before relying on diagnostics.",
                    "observation_period": f"Last {total_count} frames",
                    "supporting_readings": f"{len(valid_recent)}/{total_count} valid frames",
                }
            )
        result = {
            "device_id": device.id,
            "source": source or device.source_type,
            "is_demo": device.is_demo,
            "evaluated_at": now_utc.isoformat(),
            "observation_window": window_size,
            "health_score": None,
            "health_status": "insufficient_data",
            "health_label": STATUS_LABELS["insufficient_data"],
            "score_disclaimer": "Explainable demonstration indicator; not a scientifically validated probability of failure.",
            "reasons": [
                f"Only {len(valid_recent)} valid complete readings are available; at least 3 valid readings are required for reliable health scoring."
            ],
            "recommendations": [
                "Allow the device or simulator to transmit additional valid samples and verify sensor wiring/channels."
            ],
            "score_factors": [
                {
                    "factor": "Minimum History Requirement",
                    "deduction": 0,
                    "status": "insufficient_data",
                    "detail": f"{len(valid_recent)}/3 valid samples available.",
                }
            ],
            "advisories": advisories,
            "metrics": {
                "sample_count": total_count,
                "valid_sample_count": len(valid_recent),
                "valid_ratio": valid_ratio,
                "data_quality_status": "insufficient" if total_count == 0 else "degraded",
                "trends": {},
                "persistent_abnormalities": [],
                "voltage_stability": {"std_dev_v": None, "status": "insufficient_data"},
                "operating_pattern": {"running_ratio": 0.0, "standby_ratio": 0.0, "fault_ratio": 0.0},
            },
        }
        if persist_record:
            _save_health_snapshot(device, result)
        return result

    latest = valid_recent[0]
    window_5 = valid_recent[:5]
    recent_chron = list(reversed(valid_recent))
    span_seconds = max(0.0, (ensure_utc(recent_chron[-1].recorded_at) - ensure_utc(recent_chron[0].recorded_at)).total_seconds())
    obs_period = f"Last {len(valid_recent)} valid samples ({round(span_seconds)}s window)"

    score = 100.0
    reasons: list[str] = []
    recommendations: list[str] = []
    persistent_abnormalities: list[str] = []
    score_factors: list[dict] = []
    advisories: list[dict] = []
    has_critical_condition = False
    has_attention_condition = False

    # 1. Voltage threshold + stability check
    voltage_deduction = 0.0
    voltage_vals = [r.voltage for r in recent_chron if r.voltage is not None]
    voltage_std = _compute_std_dev(voltage_vals)
    voltage_unstable = voltage_std is not None and voltage_std > 0.25

    if latest.voltage is not None:
        if latest.voltage > settings.overvoltage_v:
            voltage_deduction += 22.0
            has_critical_condition = True
            reasons.append(
                f"Recorded voltage ({latest.voltage:.2f} V) exceeds the configured demonstration overvoltage threshold ({settings.overvoltage_v:.2f} V)."
            )
            recommendations.append("Inspect power supply regulation and adapter output voltage.")
        elif latest.relay_status == "ON" and latest.voltage < settings.undervoltage_v:
            voltage_deduction += 18.0
            has_attention_condition = True
            reasons.append(
                f"Recorded supply voltage ({latest.voltage:.2f} V) is below the configured demonstration undervoltage threshold ({settings.undervoltage_v:.2f} V)."
            )
            recommendations.append("Check power source stability and connector voltage drop under load.")

        persistent_ov = sum(1 for r in window_5 if r.voltage is not None and r.voltage > settings.overvoltage_v)
        if persistent_ov >= 3:
            voltage_deduction += 8.0
            persistent_abnormalities.append(f"Persistent overvoltage ({persistent_ov}/{len(window_5)} recent samples)")

    if voltage_unstable:
        voltage_deduction += 6.0
        has_attention_condition = True
        reasons.append(f"Supply voltage fluctuation detected (std dev {voltage_std:.3f} V across {obs_period}).")
        recommendations.append("Inspect the power supply, adapter regulation, and terminal wiring for loose contact.")
        advisories.append(
            {
                "title": "Inspect Power Supply Stability",
                "category": "voltage",
                "severity": "warning",
                "reason": f"Voltage standard deviation reached {voltage_std:.3f} V.",
                "recommendation": "Inspect power supply output regulation and wiring connections.",
                "observation_period": obs_period,
                "supporting_readings": f"Latest {latest.voltage:.2f} V, σ={voltage_std:.3f} V",
            }
        )
    elif voltage_deduction > 0:
        advisories.append(
            {
                "title": "Power Supply Voltage Out of Demonstration Range",
                "category": "voltage",
                "severity": "critical" if latest.voltage and latest.voltage > settings.overvoltage_v else "warning",
                "reason": f"Recorded voltage {latest.voltage:.2f} V outside [{settings.undervoltage_v:.2f}, {settings.overvoltage_v:.2f}] V.",
                "recommendation": "Inspect the power supply and voltage regulator before continuing demonstration.",
                "observation_period": obs_period,
                "supporting_readings": f"Latest {latest.voltage:.2f} V",
            }
        )

    score -= voltage_deduction
    score_factors.append(
        {
            "factor": "Voltage & Supply Stability",
            "deduction": round(voltage_deduction, 1),
            "status": "critical" if voltage_deduction >= 20 else ("warning" if voltage_deduction > 0 else "ok"),
            "detail": f"Latest {latest.voltage:.2f} V, σ={voltage_std if voltage_std is not None else 0:.3f} V",
        }
    )

    # 2. Current abnormalities & persistence
    current_deduction = 0.0
    repeated_oc = sum(1 for r in valid_recent if r.current is not None and r.current > settings.overcurrent_a)
    if latest.current is not None and latest.current > settings.overcurrent_a:
        current_deduction += 25.0
        has_critical_condition = True
        reasons.append(
            f"Recorded current ({latest.current:.2f} A) exceeds the configured demonstration overcurrent threshold ({settings.overcurrent_a:.2f} A)."
        )
        recommendations.append("Reduce mechanical load and inspect for motor stalling or excessive friction.")
        persistent_oc = sum(1 for r in window_5 if r.current is not None and r.current > settings.overcurrent_a)
        if persistent_oc >= 3:
            current_deduction += 8.0
            persistent_abnormalities.append(f"Persistent overcurrent ({persistent_oc}/{len(window_5)} recent samples)")

    if repeated_oc >= 3:
        advisories.append(
            {
                "title": "Repeated Abnormal Current Draw",
                "category": "current",
                "severity": "critical",
                "reason": f"Current exceeded {settings.overcurrent_a:.2f} A in {repeated_oc} of {len(valid_recent)} valid readings.",
                "recommendation": "Stop high-load testing and have a qualified technician inspect the motor load and circuit.",
                "observation_period": obs_period,
                "supporting_readings": f"Latest {latest.current:.3f} A ({repeated_oc} high samples)",
            }
        )

    score -= current_deduction
    score_factors.append(
        {
            "factor": "Current & Load Draw",
            "deduction": round(current_deduction, 1),
            "status": "critical" if current_deduction >= 20 else ("warning" if current_deduction > 0 else "ok"),
            "detail": f"Latest {latest.current:.3f} A (limit {settings.overcurrent_a:.2f} A)",
        }
    )

    # 3. Temperature level & trend
    temp_deduction = 0.0
    temp_slope = _compute_slope_per_minute([(ensure_utc(r.recorded_at), r.temperature) for r in recent_chron])
    temp_trend = _trend_label(temp_slope, 1.5, -1.5, ("rising", "stable", "cooling"))

    if latest.temperature is not None and latest.temperature > settings.overtemperature_c:
        excess = latest.temperature - settings.overtemperature_c
        temp_deduction += min(28.0, 18.0 + excess * 0.8)
        if excess >= 10.0:
            has_critical_condition = True
        else:
            has_attention_condition = True
        reasons.append(
            f"Recorded temperature ({latest.temperature:.1f} °C) exceeds the configured demonstration threshold ({settings.overtemperature_c:.1f} °C)."
        )
        recommendations.append("Allow the appliance to cool, clear ventilation paths, and check ambient heat.")
        persistent_ot = sum(1 for r in window_5 if r.temperature is not None and r.temperature > settings.overtemperature_c)
        if persistent_ot >= 3:
            temp_deduction += 7.0
            persistent_abnormalities.append(f"Persistent overheating ({persistent_ot}/{len(window_5)} recent samples)")

    if temp_trend == "rising":
        temp_deduction += 5.0
        has_attention_condition = True
        reasons.append(f"Temperature shows an upward trend (+{temp_slope:.2f} °C/min over recent samples).")
        recommendations.append("Check operating conditions, airflow, and ventilation.")

    if temp_deduction > 0:
        advisories.append(
            {
                "title": "Check Operating Conditions & Ventilation",
                "category": "thermal",
                "severity": "critical" if temp_deduction >= 22 else "warning",
                "reason": f"Temperature at {latest.temperature:.1f} °C (trend: {temp_trend}).",
                "recommendation": "Verify ventilation paths, ambient temperature, and sustained duty cycle.",
                "observation_period": obs_period,
                "supporting_readings": f"Latest {latest.temperature:.1f} °C, slope {temp_slope or 0:+.2f} °C/min",
            }
        )

    score -= temp_deduction
    score_factors.append(
        {
            "factor": "Thermal Behaviour & Trend",
            "deduction": round(temp_deduction, 1),
            "status": "critical" if temp_deduction >= 22 else ("warning" if temp_deduction > 0 else "ok"),
            "detail": f"Latest {latest.temperature:.1f} °C ({temp_trend})",
        }
    )

    # 4. Dynamic RMS vibration & trend
    vib_deduction = 0.0
    vib_slope = _compute_slope_per_minute([(ensure_utc(r.recorded_at), r.vibration) for r in recent_chron])
    vib_trend = _trend_label(vib_slope, 0.04, -0.04, ("rising", "stable", "decreasing"))
    persistent_vib = 0

    if latest.vibration is not None:
        if latest.vibration >= settings.vibration_critical_g:
            vib_deduction += 24.0
            has_critical_condition = True
            reasons.append(
                f"Recorded dynamic vibration ({latest.vibration:.3f} g RMS) exceeds the critical demonstration threshold ({settings.vibration_critical_g:.2f} g)."
            )
            recommendations.append("Check mounting fasteners, shaft alignment, and rotor balance.")
        elif latest.vibration >= settings.vibration_warning_g:
            vib_deduction += 12.0
            has_attention_condition = True
            reasons.append(
                f"Recorded dynamic vibration ({latest.vibration:.3f} g RMS) exceeds the warning demonstration threshold ({settings.vibration_warning_g:.2f} g)."
            )
            recommendations.append("Monitor mechanical mounting and inspect for loose components.")

        persistent_vib = sum(1 for r in window_5 if r.vibration is not None and r.vibration >= settings.vibration_warning_g)
        if persistent_vib >= 3:
            vib_deduction += 6.0
            persistent_abnormalities.append(f"Persistent elevated vibration ({persistent_vib}/{len(window_5)} recent samples)")

    if vib_trend == "rising":
        vib_deduction += 5.0
        has_attention_condition = True
        reasons.append(f"Dynamic vibration shows an upward trend (+{vib_slope:.3f} g/min).")

    if persistent_vib >= 3 or vib_deduction >= 12:
        advisories.append(
            {
                "title": "Inspect Mounting & Mechanical Condition",
                "category": "vibration",
                "severity": "critical" if latest.vibration and latest.vibration >= settings.vibration_critical_g else "warning",
                "reason": f"Dynamic vibration measured {latest.vibration:.3f} g RMS ({persistent_vib}/{len(window_5)} recent elevated frames).",
                "recommendation": "Inspect motor mounting bolts, base stability, and mechanical balance.",
                "observation_period": obs_period,
                "supporting_readings": f"Latest {latest.vibration:.3f} g RMS (threshold {settings.vibration_warning_g:.2f} g)",
            }
        )

    score -= vib_deduction
    score_factors.append(
        {
            "factor": "Mechanical Vibration (RMS)",
            "deduction": round(vib_deduction, 1),
            "status": "critical" if vib_deduction >= 20 else ("warning" if vib_deduction > 0 else "ok"),
            "detail": f"Latest {latest.vibration:.3f} g RMS ({vib_trend})",
        }
    )

    # 5. Current trend & historical operating pattern
    curr_slope = _compute_slope_per_minute([(ensure_utc(r.recorded_at), r.current) for r in recent_chron])
    curr_trend = _trend_label(curr_slope, 0.05, -0.05, ("rising", "stable", "decreasing"))
    pattern_deduction = 0.0
    if curr_trend == "rising":
        pattern_deduction += 4.0
        reasons.append(f"Current draw shows an upward trend (+{curr_slope:.3f} A/min).")

    running_frames = sum(1 for r in recent_desc if r.operating_status == "RUNNING")
    standby_frames = sum(1 for r in recent_desc if r.operating_status in {"IDLE", "STANDBY"})
    fault_frames = sum(1 for r in recent_desc if r.operating_status == "FAULT")
    operating_pattern = {
        "running_ratio": round(running_frames / total_count, 3),
        "standby_ratio": round(standby_frames / total_count, 3),
        "fault_ratio": round(fault_frames / total_count, 3),
    }

    # 6. Sensor data quality penalty
    quality_deduction = 0.0
    if valid_ratio < 0.85:
        quality_deduction = round((1.0 - valid_ratio) * 20.0, 1)
        has_attention_condition = True
        reasons.append(
            f"Sensor data quality is degraded ({int(valid_ratio * 100)}% valid across the last {total_count} frames)."
        )
        recommendations.append("Check sensor communication, wiring, and frame integrity.")
        advisories.append(
            {
                "title": "Check Sensor Communication",
                "category": "sensor_quality",
                "severity": "warning",
                "reason": f"Only {int(valid_ratio * 100)}% of recent telemetry frames passed completeness & range checks.",
                "recommendation": "Inspect sensor leads and verify continuous communication from all channels.",
                "observation_period": f"Last {total_count} frames",
                "supporting_readings": f"{len(valid_recent)}/{total_count} valid frames",
            }
        )

    score -= pattern_deduction + quality_deduction
    score_factors.append(
        {
            "factor": "Data Quality & Operating Pattern",
            "deduction": round(pattern_deduction + quality_deduction, 1),
            "status": "warning" if (pattern_deduction + quality_deduction) > 0 else "ok",
            "detail": f"{int(valid_ratio * 100)}% valid data; {int(operating_pattern['running_ratio'] * 100)}% running duty",
        }
    )

    score = round(max(0.0, min(100.0, score)), 1)
    health_label_override: str | None = None

    is_hardware = not device.is_demo and (source or device.source_type) == "hardware"
    is_unpowered_or_unloaded = (
        is_hardware
        and running_frames == 0
        and fault_frames == 0
        and (latest.current is None or latest.current <= settings.idle_current_threshold_a)
        and not has_critical_condition
    )

    if is_unpowered_or_unloaded:
        is_unpowered = latest.voltage is not None and latest.voltage < (settings.undervoltage_v * 0.65)
        health_status = "insufficient_data"
        health_label_override = "Unpowered / Standby Baseline" if is_unpowered else "Idle Baseline (No Motor Load)"
        score = None
        v_text = f"{latest.voltage:.2f} V" if latest.voltage is not None else "V unavailable"
        c_text = f"{latest.current:.3f} A" if latest.current is not None else "A unavailable"
        t_text = f"{latest.temperature:.1f} °C" if latest.temperature is not None else "°C unavailable"
        vib_text = f"{latest.vibration:.3f} g" if latest.vibration is not None else "g unavailable"
        reasons = [
            (
                f"All {len(valid_recent)} recent hardware frames were recorded with the motor supply disconnected/unpowered "
                f"({v_text}, {c_text}). No fault is indicated, and active motor health under load has not been measured yet."
                if is_unpowered
                else f"All {len(valid_recent)} recent hardware frames show the motor idle with no active current draw "
                f"({v_text}, {c_text}). Active running health awaits loaded operation."
            )
        ]
        recommendations = [
            "Measure disconnected supply voltage at the bench with a multimeter, then collect supervised nominal 6 V running telemetry before evaluating active motor health."
        ]
        score_factors.append(
            {
                "factor": "Supply & Load Verification",
                "deduction": 0,
                "status": "insufficient_data",
                "detail": health_label_override,
            }
        )
        advisories = [
            {
                "title": "Awaiting Powered Motor Baseline",
                "category": "calibration",
                "severity": "info",
                "reason": reasons[0],
                "recommendation": recommendations[0],
                "observation_period": obs_period,
                "supporting_readings": f"{v_text}, {c_text}, {t_text}, {vib_text}",
            }
        ]
    elif has_critical_condition or score < 55.0:
        health_status = "critical"
    elif has_attention_condition or score < 85.0:
        health_status = "attention_required"
    else:
        health_status = "normal"

    if not reasons:
        reasons.append("All monitored readings are within configured demonstration thresholds with stable recent trends.")
    if not recommendations:
        recommendations.append("Continue routine observation; no immediate maintenance action indicated by current thresholds.")
    if not advisories:
        advisories.append(
            {
                "title": "Nominal Operating Condition",
                "category": "routine",
                "severity": "info",
                "reason": "Voltage, current, temperature, vibration, and sensor quality are within configured baselines.",
                "recommendation": "Maintain regular periodic observation.",
                "observation_period": obs_period,
                "supporting_readings": f"{latest.voltage:.2f} V, {latest.current:.3f} A, {latest.temperature:.1f} °C, {latest.vibration:.3f} g",
            }
        )

    unique_recommendations = list(dict.fromkeys(recommendations))

    result = {
        "device_id": device.id,
        "source": source or device.source_type,
        "is_demo": device.is_demo,
        "evaluated_at": now_utc.isoformat(),
        "observation_window": window_size,
        "health_score": score,
        "health_status": health_status,
        "health_label": health_label_override or STATUS_LABELS[health_status],
        "score_disclaimer": "Explainable demonstration indicator; not a scientifically validated probability of failure.",
        "reasons": reasons,
        "recommendations": unique_recommendations,
        "score_factors": score_factors,
        "advisories": advisories,
        "metrics": {
            "sample_count": total_count,
            "valid_sample_count": len(valid_recent),
            "valid_ratio": valid_ratio,
            "data_quality_status": "good" if valid_ratio >= 0.9 else ("fair" if valid_ratio >= 0.7 else "poor"),
            "persistent_abnormalities": persistent_abnormalities,
            "voltage_stability": {
                "std_dev_v": voltage_std,
                "status": "unstable" if voltage_unstable else "stable",
            },
            "operating_pattern": operating_pattern,
            "trends": {
                "temperature": {"status": temp_trend, "slope_per_min": temp_slope, "unit": "°C/min"},
                "current": {"status": curr_trend, "slope_per_min": curr_slope, "unit": "A/min"},
                "vibration": {"status": vib_trend, "slope_per_min": vib_slope, "unit": "g/min"},
            },
        },
    }

    if persist_record:
        _save_health_snapshot(device, result)
    return result


def get_health_history(device_id: str, source: str | None = None, limit: int = 40) -> list[dict]:
    """Return historical ApplianceHealthRecord snapshots in chronological order."""
    q = ApplianceHealthRecord.query.filter_by(device_id=device_id)
    if source:
        q = q.filter_by(source=source)
    rows = q.order_by(ApplianceHealthRecord.evaluated_at.desc(), ApplianceHealthRecord.id.desc()).limit(limit).all()
    return [r.to_dict() for r in reversed(rows)]


def _save_health_snapshot(device: Device, health_dict: dict) -> None:
    record = ApplianceHealthRecord(
        device_id=device.id,
        source=health_dict["source"],
        is_demo=health_dict["is_demo"],
        health_score=health_dict["health_score"],
        health_status=health_dict["health_status"],
        reasons_json=json.dumps(health_dict["reasons"]),
        recommendations_json=json.dumps(health_dict["recommendations"]),
        metrics_json=json.dumps(health_dict["metrics"]),
    )
    db.session.add(record)
    device.last_health_score = health_dict["health_score"]
    device.last_health_status = health_dict["health_status"]
