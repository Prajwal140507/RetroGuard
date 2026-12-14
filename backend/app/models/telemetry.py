"""Telemetry readings, energy integration records, alerts, and health records."""

import json
from app.extensions import db
from app.models.device import ensure_utc, utc_now


class SensorReading(db.Model):
    """Time-series electrical and environmental measurements per sample."""

    __tablename__ = "sensor_readings"
    __table_args__ = (
        db.UniqueConstraint("device_id", "sample_id", name="uq_device_sample_id"),
        db.Index("ix_readings_device_recorded_at", "device_id", "recorded_at"),
        db.Index("ix_readings_device_source_time", "device_id", "source", "recorded_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    sample_id = db.Column(db.String(128), nullable=False)
    source = db.Column(db.String(32), nullable=False, default="simulator", index=True)
    is_demo = db.Column(db.Boolean, nullable=False, default=True, index=True)

    recorded_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    received_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)

    voltage = db.Column(db.Float, nullable=True)
    current = db.Column(db.Float, nullable=True)
    temperature = db.Column(db.Float, nullable=True)
    # Dynamic RMS vibration magnitude in g (excludes static 1 g gravitational acceleration)
    vibration = db.Column(db.Float, nullable=True)
    power_w = db.Column(db.Float, nullable=True)

    relay_status = db.Column(db.String(16), nullable=False, default="UNKNOWN")
    operating_status = db.Column(db.String(32), nullable=False, default="IDLE")
    is_valid = db.Column(db.Boolean, nullable=False, default=True)
    data_quality = db.Column(db.String(24), nullable=False, default="valid")
    quality_notes = db.Column(db.Text, nullable=True)
    scenario = db.Column(db.String(64), nullable=True)
    relay_demo_status = db.Column(db.String(16), nullable=True)
    relay_demo_remaining_seconds = db.Column(db.Integer, nullable=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "device_id": self.device_id,
            "sample_id": self.sample_id,
            "source": self.source,
            "is_demo": self.is_demo,
            "timestamp": ensure_utc(self.recorded_at).isoformat(),
            "received_at": ensure_utc(self.received_at).isoformat(),
            "voltage": self.voltage,
            "current": self.current,
            "temperature": self.temperature,
            "vibration": self.vibration,
            "power_w": self.power_w,
            "relay_status": self.relay_status,
            "operating_status": self.operating_status,
            "is_valid": self.is_valid,
            "data_quality": self.data_quality,
            "quality_notes": self.quality_notes,
            "scenario": self.scenario,
            "relay_demo_status": self.relay_demo_status,
            "relay_demo_remaining_seconds": self.relay_demo_remaining_seconds,
        }


class EnergyRecord(db.Model):
    """Timestamp-integrated energy and INR cost increments between valid samples."""

    __tablename__ = "energy_records"
    __table_args__ = (
        db.Index("ix_energy_device_period_end", "device_id", "period_end"),
        db.Index("ix_energy_device_source_end", "device_id", "source", "period_end"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    reading_id = db.Column(db.Integer, db.ForeignKey("sensor_readings.id"), unique=True, nullable=False)
    source = db.Column(db.String(32), nullable=False, default="simulator", index=True)
    is_demo = db.Column(db.Boolean, nullable=False, default=True, index=True)

    period_start = db.Column(db.DateTime(timezone=True), nullable=False)
    period_end = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    elapsed_seconds = db.Column(db.Float, nullable=False, default=0.0)
    avg_power_w = db.Column(db.Float, nullable=False, default=0.0)
    energy_wh = db.Column(db.Float, nullable=False, default=0.0)
    energy_kwh = db.Column(db.Float, nullable=False, default=0.0)
    tariff_inr_per_kwh = db.Column(db.Float, nullable=False, default=7.50)
    cost_inr = db.Column(db.Float, nullable=False, default=0.0)
    integration_status = db.Column(db.String(32), nullable=False, default="integrated")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "device_id": self.device_id,
            "reading_id": self.reading_id,
            "source": self.source,
            "is_demo": self.is_demo,
            "period_start": ensure_utc(self.period_start).isoformat(),
            "period_end": ensure_utc(self.period_end).isoformat(),
            "elapsed_seconds": round(self.elapsed_seconds, 3),
            "avg_power_w": round(self.avg_power_w, 4),
            "energy_wh": round(self.energy_wh, 6),
            "energy_kwh": round(self.energy_kwh, 8),
            "tariff_inr_per_kwh": self.tariff_inr_per_kwh,
            "cost_inr": round(self.cost_inr, 6),
            "integration_status": self.integration_status,
        }


class Alert(db.Model):
    """Deduplicated threshold, sensor quality, offline, and advisory alerts."""

    __tablename__ = "alerts"
    __table_args__ = (
        db.Index("ix_alerts_device_status_time", "device_id", "status", "last_triggered_at"),
        db.Index("ix_alerts_dedup_status", "dedup_key", "status"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    source = db.Column(db.String(32), nullable=False, default="simulator", index=True)
    is_demo = db.Column(db.Boolean, nullable=False, default=True, index=True)

    alert_type = db.Column(db.String(64), nullable=False, index=True)
    dedup_key = db.Column(db.String(160), nullable=False, index=True)
    title = db.Column(db.String(160), nullable=False)
    description = db.Column(db.Text, nullable=False)
    severity = db.Column(db.String(24), nullable=False, default="warning")

    recorded_value = db.Column(db.Float, nullable=True)
    unit = db.Column(db.String(16), nullable=True)
    threshold_value = db.Column(db.Float, nullable=True)

    status = db.Column(db.String(24), nullable=False, default="active", index=True)
    occurrence_count = db.Column(db.Integer, nullable=False, default=1)
    acknowledged = db.Column(db.Boolean, nullable=False, default=False)
    acknowledged_at = db.Column(db.DateTime(timezone=True), nullable=True)
    acknowledged_by = db.Column(db.String(64), nullable=True)

    first_triggered_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    last_triggered_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    resolved_at = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "device_id": self.device_id,
            "source": self.source,
            "is_demo": self.is_demo,
            "alert_type": self.alert_type,
            "title": self.title,
            "description": self.description,
            "severity": self.severity,
            "recorded_value": self.recorded_value,
            "unit": self.unit,
            "threshold_value": self.threshold_value,
            "status": self.status,
            "occurrence_count": self.occurrence_count,
            "acknowledged": self.acknowledged,
            "acknowledged_at": ensure_utc(self.acknowledged_at).isoformat() if self.acknowledged_at else None,
            "acknowledged_by": self.acknowledged_by,
            "first_triggered_at": ensure_utc(self.first_triggered_at).isoformat(),
            "last_triggered_at": ensure_utc(self.last_triggered_at).isoformat(),
            "resolved_at": ensure_utc(self.resolved_at).isoformat() if self.resolved_at else None,
        }


class ApplianceHealthRecord(db.Model):
    """Snapshot of explainable appliance health scoring and trend analysis."""

    __tablename__ = "appliance_health_records"
    __table_args__ = (
        db.Index("ix_health_device_eval_at", "device_id", "evaluated_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    source = db.Column(db.String(32), nullable=False, default="simulator")
    is_demo = db.Column(db.Boolean, nullable=False, default=True)
    evaluated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)

    health_score = db.Column(db.Float, nullable=True)
    health_status = db.Column(db.String(32), nullable=False)
    reasons_json = db.Column(db.Text, nullable=False, default="[]")
    recommendations_json = db.Column(db.Text, nullable=False, default="[]")
    metrics_json = db.Column(db.Text, nullable=False, default="{}")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "device_id": self.device_id,
            "source": self.source,
            "is_demo": self.is_demo,
            "evaluated_at": ensure_utc(self.evaluated_at).isoformat(),
            "health_score": self.health_score,
            "health_status": self.health_status,
            "reasons": json.loads(self.reasons_json) if self.reasons_json else [],
            "recommendations": json.loads(self.recommendations_json) if self.recommendations_json else [],
            "metrics": json.loads(self.metrics_json) if self.metrics_json else {},
        }


class AiAnomalyRecord(db.Model):
    """Persisted Isolation Forest anomaly inference result per valid reading."""

    __tablename__ = "ai_anomaly_records"
    __table_args__ = (
        db.Index("ix_ai_device_eval_at", "device_id", "evaluated_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    reading_id = db.Column(db.Integer, db.ForeignKey("sensor_readings.id"), nullable=True, index=True)
    source = db.Column(db.String(32), nullable=False, default="simulator", index=True)
    is_demo = db.Column(db.Boolean, nullable=False, default=True)
    evaluated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)

    available = db.Column(db.Boolean, nullable=False, default=True)
    is_anomaly = db.Column(db.Boolean, nullable=False, default=False)
    behavior_label = db.Column(db.String(48), nullable=False, default="Normal Behaviour")
    anomaly_score = db.Column(db.Float, nullable=True)
    raw_decision_score = db.Column(db.Float, nullable=True)
    model_version = db.Column(db.String(64), nullable=False, default="unavailable")
    deviations_json = db.Column(db.Text, nullable=False, default="[]")
    explanation = db.Column(db.Text, nullable=False, default="")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "device_id": self.device_id,
            "reading_id": self.reading_id,
            "source": self.source,
            "is_demo": self.is_demo,
            "evaluated_at": ensure_utc(self.evaluated_at).isoformat(),
            "available": self.available,
            "is_anomaly": self.is_anomaly,
            "behavior_label": self.behavior_label,
            "anomaly_score": self.anomaly_score,
            "raw_decision_score": self.raw_decision_score,
            "model_version": self.model_version,
            "contributing_deviations": json.loads(self.deviations_json) if self.deviations_json else [],
            "explanation": self.explanation,
        }

