"""Blueprint registration for RetroGuard REST API."""

from flask import Flask
from app.routes.alerts_settings import alerts_settings_bp
from app.routes.health import health_bp
from app.routes.simulator import simulator_bp
from app.routes.telemetry import telemetry_bp


def register_blueprints(app: Flask) -> None:
    app.register_blueprint(health_bp)
    app.register_blueprint(telemetry_bp)
    app.register_blueprint(alerts_settings_bp)
    app.register_blueprint(simulator_bp)
