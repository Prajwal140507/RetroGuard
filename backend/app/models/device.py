"""Device, connectivity status history, and simulator state models."""

from datetime import datetime, timezone
from app.extensions import db


def utc_now() -> datetime:
    """Return timezone-aware UTC datetime."""
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime | None) -> datetime | None:
    """Attach UTC timezone if SQLite returned a naive datetime."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class Device(db.Model):
    """Registered monitored appliance / IoT endpoint (simulator or hardware)."""

    __tablename__ = "devices"

    id = db.Column(db.String(64), primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    appliance_type = db.Column(db.String(64), nullable=False, default="dc_motor")
    source_type = db.Column(db.String(32), nullable=False, default="simulator", index=True)
    is_demo = db.Column(db.Boolean, nullable=False, default=True, index=True)
    tariff_inr_per_kwh = db.Column(db.Float, nullable=False, default=7.50)
    offline_timeout_seconds = db.Column(db.Integer, nullable=False, default=20)

    last_seen_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
    last_sample_id = db.Column(db.String(128), nullable=True)
    last_relay_status = db.Column(db.String(16), nullable=False, default="UNKNOWN")
    last_operating_status = db.Column(db.String(32), nullable=False, default="OFFLINE")
    last_health_score = db.Column(db.Float, nullable=True)
    last_health_status = db.Column(db.String(32), nullable=False, default="insufficient_data")

    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)

    def to_dict(self, is_online: bool = False) -> dict:
        last_seen = ensure_utc(self.last_seen_at)
        return {
            "id": self.id,
            "name": self.name,
            "appliance_type": self.appliance_type,
            "source_type": self.source_type,
            "is_demo": self.is_demo,
            "tariff_inr_per_kwh": self.tariff_inr_per_kwh,
            "offline_timeout_seconds": self.offline_timeout_seconds,
            "is_online": is_online,
            "connectivity_status": "online" if is_online else "offline",
            "last_seen_at": last_seen.isoformat() if last_seen else None,
            "last_sample_id": self.last_sample_id,
            "last_relay_status": self.last_relay_status,
            "last_operating_status": self.last_operating_status if is_online else "OFFLINE",
            "last_health_score": self.last_health_score,
            "last_health_status": self.last_health_status if is_online else "device_offline",
            "created_at": ensure_utc(self.created_at).isoformat(),
            "updated_at": ensure_utc(self.updated_at).isoformat(),
        }


class DeviceStatusHistory(db.Model):
    """Audit trail of device online/offline transitions and operating mode changes."""

    __tablename__ = "device_status_history"
    __table_args__ = (
        db.Index("ix_status_history_device_time", "device_id", "recorded_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    source = db.Column(db.String(32), nullable=False, default="simulator")
    is_demo = db.Column(db.Boolean, nullable=False, default=True)
    connectivity_status = db.Column(db.String(32), nullable=False)
    operating_status = db.Column(db.String(32), nullable=False)
    relay_status = db.Column(db.String(16), nullable=False)
    reason = db.Column(db.String(255), nullable=False)
    recorded_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "device_id": self.device_id,
            "source": self.source,
            "is_demo": self.is_demo,
            "connectivity_status": self.connectivity_status,
            "operating_status": self.operating_status,
            "relay_status": self.relay_status,
            "reason": self.reason,
            "recorded_at": ensure_utc(self.recorded_at).isoformat(),
        }


class SimulatorState(db.Model):
    """Persisted desired configuration for the Virtual Arduino Simulator."""

    __tablename__ = "simulator_state"

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), unique=True, nullable=False)
    is_running = db.Column(db.Boolean, nullable=False, default=False)
    scenario = db.Column(db.String(64), nullable=False, default="normal")
    relay_status = db.Column(db.String(16), nullable=False, default="ON")
    interval_seconds = db.Column(db.Float, nullable=False, default=2.0)
    simulate_offline = db.Column(db.Boolean, nullable=False, default=False)
    overrides_json = db.Column(db.Text, nullable=True)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class SimulatorCommandHistory(db.Model):
    """Log of all simulation and control commands issued through the API."""

    __tablename__ = "simulator_command_history"
    __table_args__ = (
        db.Index("ix_sim_cmd_device_time", "device_id", "issued_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)
    command_type = db.Column(db.String(64), nullable=False)
    payload_json = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(32), nullable=False, default="applied")
    target_mode = db.Column(db.String(32), nullable=False, default="simulator")
    note = db.Column(db.String(255), nullable=False, default="")
    issued_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)

    def to_dict(self) -> dict:
        import json

        return {
            "id": self.id,
            "device_id": self.device_id,
            "command_type": self.command_type,
            "payload": json.loads(self.payload_json) if self.payload_json else {},
            "status": self.status,
            "target_mode": self.target_mode,
            "note": self.note,
            "issued_at": ensure_utc(self.issued_at).isoformat(),
        }


class HardwareRelayCommand(db.Model):
    """Authenticated hardware relay command lifecycle (dry-run vs physical)."""

    __tablename__ = "hardware_relay_commands"
    __table_args__ = (
        db.Index("ix_hw_relay_cmd_device_issued", "device_id", "issued_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    command_id = db.Column(db.String(64), unique=True, nullable=False, index=True)
    client_request_id = db.Column(db.String(64), nullable=True, index=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), nullable=False, index=True)

    requested_state = db.Column(db.String(16), nullable=False)  # ON | OFF
    command_mode = db.Column(db.String(16), nullable=False, default="dry_run")  # dry_run | physical
    status = db.Column(db.String(24), nullable=False, default="requested", index=True)
    physical_actuation = db.Column(db.Boolean, nullable=False, default=False)
    physical_confirmed_state = db.Column(db.String(16), nullable=False, default="UNKNOWN")

    requested_by = db.Column(db.String(64), nullable=False, default="operator")
    ack_note = db.Column(db.String(255), nullable=False, default="")

    issued_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    delivered_at = db.Column(db.DateTime(timezone=True), nullable=True)
    acknowledged_at = db.Column(db.DateTime(timezone=True), nullable=True)
    confirmed_at = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self) -> dict:
        delivered = ensure_utc(self.delivered_at)
        acked = ensure_utc(self.acknowledged_at)
        confirmed = ensure_utc(self.confirmed_at)
        return {
            "id": self.id,
            "command_id": self.command_id,
            "client_request_id": self.client_request_id,
            "device_id": self.device_id,
            "requested_state": self.requested_state,
            "command_mode": self.command_mode,
            "status": self.status,
            "physical_actuation": bool(self.physical_actuation),
            "physical_confirmed_state": self.physical_confirmed_state,
            "requested_by": self.requested_by,
            "ack_note": self.ack_note,
            "issued_at": ensure_utc(self.issued_at).isoformat(),
            "expires_at": ensure_utc(self.expires_at).isoformat(),
            "delivered_at": delivered.isoformat() if delivered else None,
            "acknowledged_at": acked.isoformat() if acked else None,
            "confirmed_at": confirmed.isoformat() if confirmed else None,
        }

