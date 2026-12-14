"""Flask application factory for RetroGuard."""

import json
import logging
import os
import sys
from pathlib import Path
import click
from flask import Flask, current_app, jsonify
from werkzeug.exceptions import HTTPException

from app.config import Config, resolve_physical_relay_control
from app.extensions import cors, db, limiter, migrate
from app.routes import register_blueprints
from app.services.auth_service import (
    ensure_default_operator,
    get_operator_auth_diagnostics,
    upsert_operator_account,
)
from app.services.telemetry_service import ensure_default_device_seeded, seed_demo_dataset


class JsonLogFormatter(logging.Formatter):
    """Structured JSON formatter for clear backend observability."""

    def format(self, record: logging.LogRecord) -> str:
        log_obj = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            log_obj["exception"] = self.formatException(record.exc_info)
        return json.dumps(log_obj)


def _configure_logging(app: Flask) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonLogFormatter())
    app.logger.handlers.clear()
    app.logger.addHandler(handler)
    app.logger.setLevel(logging.INFO)


def create_app(config_class: type[Config] = Config, initialize_seed: bool = True) -> Flask:
    """Create and configure the Flask application instance."""
    app = Flask(__name__)
    app.config.from_object(config_class)
    if not app.config.get("TESTING"):
        app.config["FLASK_ENV"] = os.getenv("FLASK_ENV", "development").lower()
        app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", app.config["SECRET_KEY"])
        app.config["ALLOW_PHYSICAL_RELAY_CONTROL"] = resolve_physical_relay_control(
            os.getenv("ALLOW_PHYSICAL_RELAY_CONTROL")
        )
        app.config["OPERATOR_USERNAME"] = os.getenv("OPERATOR_USERNAME", "operator").strip() or "operator"
        app.config["OPERATOR_PASSWORD"] = os.getenv("OPERATOR_PASSWORD", "retroguard-demo-pass")
    app.json.sort_keys = False
    if not app.config.get("TESTING"):
        config_class.validate_production_safety()

    _configure_logging(app)

    db.init_app(app)
    migrations_dir = Path(__file__).resolve().parent.parent / "migrations"
    migrate.init_app(app, db, directory=str(migrations_dir))
    cors.init_app(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=False,
    )
    limiter.init_app(app)

    # Ensure models are imported before migrations/create_all
    from app import models  # noqa: F401

    register_blueprints(app)
    _register_error_handlers(app)
    _register_cli_commands(app)

    skip_bootstrap = os.getenv("RETROGUARD_SKIP_DB_BOOTSTRAP") == "1" or (
        "db" in sys.argv
    )
    if initialize_seed and not skip_bootstrap:
        with app.app_context():
            # Create tables automatically only when database is fresh or in tests
            inspector = db.inspect(db.engine)
            if not inspector.has_table("devices"):
                db.create_all()
            ensure_default_operator()
            ensure_default_device_seeded()
            if not app.config.get("TESTING"):
                from app.analytics.ai_anomaly import load_model_bundle

                load_model_bundle(allow_auto_train=app.config.get("AI_AUTO_TRAIN", True))

    return app


def _register_error_handlers(app: Flask) -> None:
    @app.errorhandler(429)
    def handle_rate_limit(exc):
        return (
            jsonify(
                {
                    "error": "RATE_LIMIT_EXCEEDED",
                    "message": "Too many requests. Please slow down and retry shortly.",
                    "detail": str(exc.description),
                }
            ),
            429,
        )

    @app.errorhandler(HTTPException)
    def handle_http_exception(exc: HTTPException):
        return (
            jsonify(
                {
                    "error": exc.name.upper().replace(" ", "_"),
                    "message": exc.description,
                }
            ),
            exc.code or 500,
        )

    @app.errorhandler(Exception)
    def handle_unexpected_exception(exc: Exception):
        app.logger.exception("Unhandled server exception: %s", exc)
        return (
            jsonify(
                {
                    "error": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected error occurred on the server.",
                }
            ),
            500,
        )


def _register_cli_commands(app: Flask) -> None:
    @app.cli.command("seed-demo")
    def seed_demo_command():
        """Seed a clearly labelled demonstration dataset into the database."""
        summary = seed_demo_dataset(count=15)
        print(f"Seeded demonstration dataset: {summary}")

    @app.cli.command("reset-operator")
    @click.option("--username", default=None, help="Operator username to create or update (defaults to OPERATOR_USERNAME).")
    @click.option("--password", default=None, help="New operator password (prompts if omitted unless --from-env is set).")
    @click.option("--from-env", is_flag=True, help="Synchronize operator account non-interactively from OPERATOR_USERNAME/OPERATOR_PASSWORD.")
    def reset_operator_command(username: str | None, password: str | None, from_env: bool):
        """Initialize or reset operator sign-in credentials."""
        if from_env:
            target_username = (current_app.config.get("OPERATOR_USERNAME") or "operator").strip() or "operator"
            target_password = str(current_app.config.get("OPERATOR_PASSWORD") or "")
            if not target_password:
                raise click.ClickException("OPERATOR_PASSWORD is not set in environment.")
        else:
            default_user = (current_app.config.get("OPERATOR_USERNAME") or "operator").strip() or "operator"
            target_username = (username or default_user).strip() or "operator"
            target_password = password or click.prompt("Password", hide_input=True, confirmation_prompt=True)

        action = upsert_operator_account(target_username, target_password)
        print(f"Operator account '{target_username}' {action} successfully.")

    @app.cli.command("verify-operator")
    def verify_operator_command():
        """Verify operator account sync status using strictly boolean diagnostics."""
        print(json.dumps(get_operator_auth_diagnostics()))
