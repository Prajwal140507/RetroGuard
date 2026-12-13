"""Flask application factory for RetroGuard."""

import json
import logging
import os
import sys
from pathlib import Path
import click
from flask import Flask, jsonify
from werkzeug.exceptions import HTTPException

from app.config import Config, resolve_physical_relay_control
from app.extensions import cors, db, limiter, migrate
from app.routes import register_blueprints
from app.services.auth_service import ensure_default_operator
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
        app.config["ALLOW_PHYSICAL_RELAY_CONTROL"] = resolve_physical_relay_control(
            os.getenv("ALLOW_PHYSICAL_RELAY_CONTROL")
        )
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
    @click.option("--username", default="operator", help="Operator username to create or update.")
    @click.option("--password", prompt=True, hide_input=True, confirmation_prompt=True, help="New operator password.")
    def reset_operator_command(username: str, password: str):
        """Initialize or reset local operator sign-in credentials."""
        from werkzeug.security import generate_password_hash
        from app.models import AuthorizedUser

        user = AuthorizedUser.query.filter_by(username=username).first()
        if user is None:
            user = AuthorizedUser(
                username=username,
                password_hash=generate_password_hash(password),
                role="operator",
                is_active=True,
            )
            db.session.add(user)
            action = "created"
        else:
            user.password_hash = generate_password_hash(password)
            user.is_active = True
            action = "updated"
        db.session.commit()
        print(f"Operator account '{username}' {action} successfully.")
