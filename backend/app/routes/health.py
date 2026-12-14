"""System health check and operator authentication routes."""

from datetime import datetime, timezone
from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import text

from app.extensions import db, limiter
from app.services.auth_service import (
    _is_valid_operator_request,
    authenticate_operator,
    get_operator_auth_diagnostics,
    issue_operator_token,
    require_operator_auth,
)

health_bp = Blueprint("health", __name__, url_prefix="/api/v1")


@health_bp.get("/health")
@limiter.exempt
def health_check():
    """Verify API availability and database connectivity."""
    db_ok = True
    try:
        db.session.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    operator_auth_synced = False
    if db_ok:
        try:
            diag = get_operator_auth_diagnostics()
            operator_auth_synced = bool(
                diag["operator_exists"]
                and diag["operator_is_active"]
                and diag["password_hash_matches_env"]
            )
        except Exception:
            operator_auth_synced = False

    status_code = 200 if db_ok else 503
    return (
        jsonify(
            {
                "status": "ok" if db_ok else "degraded",
                "service": current_app.config["APP_NAME"],
                "version": current_app.config["APP_VERSION"],
                "database": "connected" if db_ok else "error",
                "physical_relay_control_enabled": current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"],
                "operator_auth_synced": operator_auth_synced,
                "timestamp_utc": datetime.now(timezone.utc).isoformat(),
            }
        ),
        status_code,
    )


@health_bp.post("/auth/login")
@limiter.limit("20 per minute")
def operator_login():
    """Authenticate an operator and issue a signed bearer token."""
    body = request.get_json(silent=True) or {}
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    if not username or not password:
        return (
            jsonify(
                {
                    "error": "VALIDATION_ERROR",
                    "message": "Both 'username' and 'password' are required.",
                }
            ),
            400,
        )

    user = authenticate_operator(username, password)
    if user is None:
        return (
            jsonify(
                {
                    "error": "INVALID_CREDENTIALS",
                    "message": "Invalid operator username or password.",
                }
            ),
            401,
        )

    token = issue_operator_token(user)
    return (
        jsonify(
            {
                "access_token": token,
                "token_type": "Bearer",
                "expires_in_seconds": current_app.config["AUTH_TOKEN_TTL_SECONDS"],
                "user": {"username": user.username, "role": user.role},
            }
        ),
        200,
    )


@health_bp.get("/auth/session")
def check_session():
    """Inspect whether the current request carries valid operator credentials."""
    ok, actor = _is_valid_operator_request()
    return jsonify({"authenticated": ok, "operator": actor}), 200


@health_bp.get("/auth/diagnostics")
@require_operator_auth
def operator_auth_diagnostics():
    """Return strictly boolean operator sync diagnostics (never secrets or hashes)."""
    return jsonify(get_operator_auth_diagnostics()), 200
