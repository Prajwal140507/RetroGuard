"""Application settings and authorized operator accounts."""

from app.extensions import db
from app.models.device import ensure_utc, utc_now


class AppSetting(db.Model):
    """Configurable demonstration thresholds, tariff, and UI preferences per device."""

    __tablename__ = "app_settings"

    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.id"), unique=True, nullable=False, index=True)
    appliance_name = db.Column(db.String(120), nullable=False, default="DC Motor Demo Unit")
    tariff_inr_per_kwh = db.Column(db.Float, nullable=False, default=7.50)

    # Configurable demonstration thresholds (not universal electrical safety ratings)
    overvoltage_v = db.Column(db.Float, nullable=False, default=5.6)
    undervoltage_v = db.Column(db.Float, nullable=False, default=4.3)
    overcurrent_a = db.Column(db.Float, nullable=False, default=0.85)
    overtemperature_c = db.Column(db.Float, nullable=False, default=45.0)
    vibration_warning_g = db.Column(db.Float, nullable=False, default=0.25)
    vibration_critical_g = db.Column(db.Float, nullable=False, default=0.50)
    idle_current_threshold_a = db.Column(db.Float, nullable=False, default=0.05)

    offline_timeout_seconds = db.Column(db.Integer, nullable=False, default=20)
    data_refresh_interval_ms = db.Column(db.Integer, nullable=False, default=2000)
    notifications_enabled = db.Column(db.Boolean, nullable=False, default=True)
    reduced_motion = db.Column(db.Boolean, nullable=False, default=False)
    demo_mode = db.Column(db.Boolean, nullable=False, default=True)
    timezone = db.Column(db.String(64), nullable=False, default="Asia/Kolkata")
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)

    def to_dict(self) -> dict:
        return {
            "device_id": self.device_id,
            "appliance_name": self.appliance_name,
            "tariff_inr_per_kwh": self.tariff_inr_per_kwh,
            "thresholds": {
                "overvoltage_v": self.overvoltage_v,
                "undervoltage_v": self.undervoltage_v,
                "overcurrent_a": self.overcurrent_a,
                "overtemperature_c": self.overtemperature_c,
                "vibration_warning_g": self.vibration_warning_g,
                "vibration_critical_g": self.vibration_critical_g,
                "idle_current_threshold_a": self.idle_current_threshold_a,
            },
            "offline_timeout_seconds": self.offline_timeout_seconds,
            "data_refresh_interval_ms": self.data_refresh_interval_ms,
            "notifications_enabled": self.notifications_enabled,
            "reduced_motion": self.reduced_motion,
            "demo_mode": self.demo_mode,
            "timezone": self.timezone,
            "updated_at": ensure_utc(self.updated_at).isoformat(),
        }


class AuthorizedUser(db.Model):
    """Authorized operator account for protected settings, alerts, and simulator endpoints."""

    __tablename__ = "authorized_users"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(64), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(32), nullable=False, default="operator")
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utc_now)
