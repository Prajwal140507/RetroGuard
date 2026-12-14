"""Authentication helpers for device telemetry ingestion and protected operator endpoints."""

from functools import wraps
import hmac
import os
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from app.extensions import db
from app.models import AuthorizedUser


def upsert_operator_account(username: str, password: str) -> str:
    """Create or update an active operator account and return the action ('created', 'updated', or 'unchanged')."""
    cleaned_user = username.strip() or "operator"
    user = AuthorizedUser.query.filter_by(username=cleaned_user).first()
    if user is None:
        try:
            db.session.add(
                AuthorizedUser(
                    username=cleaned_user,
                    password_hash=generate_password_hash(password),
                    role="operator",
                    is_active=True,
                )
            )
            db.session.commit()
            return "created"
        except IntegrityError:
            db.session.rollback()
            user = AuthorizedUser.query.filter_by(username=cleaned_user).first()
            if user is None:
                raise

    if not user.is_active or not check_password_hash(user.password_hash, password):
        user.password_hash = generate_password_hash(password)
        user.is_active = True
        db.session.commit()
        return "updated"

    return "unchanged"


def get_operator_auth_diagnostics() -> dict[str, bool]:
    """Return strictly boolean operator auth checks without exposing secrets or hashes."""
    username = (current_app.config.get("OPERATOR_USERNAME") or "operator").strip() or "operator"
    password = str(current_app.config.get("OPERATOR_PASSWORD") or "")
    env_user_set = bool(os.getenv("OPERATOR_USERNAME"))
    env_pass_set = bool(os.getenv("OPERATOR_PASSWORD"))

    user = AuthorizedUser.query.filter_by(username=username).first()
    exists = user is not None
    is_active = bool(user and user.is_active)
    hash_matches = bool(user and password and check_password_hash(user.password_hash, password))
    return {
        "operator_exists": exists,
        "operator_is_active": is_active,
        "env_username_configured": env_user_set,
        "env_password_configured": env_pass_set,
        "password_hash_matches_env": hash_matches,
    }


def ensure_default_operator() -> None:
    """Ensure the configured operator account exists and stays synced with env credentials."""
    username = (current_app.config.get("OPERATOR_USERNAME") or "operator").strip() or "operator"
    password = str(current_app.config.get("OPERATOR_PASSWORD") or "")
    if not password:
        return

    existing_any = AuthorizedUser.query.first()
    is_production = str(current_app.config.get("FLASK_ENV", "development")).lower() == "production"
    env_configured = bool(os.getenv("OPERATOR_PASSWORD") or os.getenv("OPERATOR_USERNAME"))

    if existing_any is not None and not (is_production or env_configured):
        diag = get_operator_auth_diagnostics()
        current_app.logger.info(
            "Operator startup verification: sync_skipped=True operator_exists=%s operator_is_active=%s hash_matches_env=%s",
            diag["operator_exists"],
            diag["operator_is_active"],
            diag["password_hash_matches_env"],
        )
        return

    action = upsert_operator_account(username, password)
    diag = get_operator_auth_diagnostics()
    current_app.logger.info(
        "Operator startup verification: sync_action=%s operator_exists=%s operator_is_active=%s env_user_set=%s env_pass_set=%s hash_matches_env=%s",
        action,
        diag["operator_exists"],
        diag["operator_is_active"],
        diag["env_username_configured"],
        diag["env_password_configured"],
        diag["password_hash_matches_env"],
    )


def authenticate_operator(username: str, password: str) -> AuthorizedUser | None:
    """Verify operator credentials against stored password hash."""
    cleaned = username.strip()
    if not cleaned or not password:
        return None
    user = AuthorizedUser.query.filter_by(username=cleaned, is_active=True).first()
    if user and check_password_hash(user.password_hash, password):
        return user
    return None


def issue_operator_token(user: AuthorizedUser) -> str:
    """Generate a signed time-limited bearer token."""
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="retroguard-operator")
    return serializer.dumps({"sub": user.username, "role": user.role})


def verify_operator_token(token: str) -> dict | None:
    """Validate bearer token signature and expiration."""
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="retroguard-operator")
    try:
        return serializer.loads(token, max_age=current_app.config["AUTH_TOKEN_TTL_SECONDS"])
    except (BadSignature, SignatureExpired):
        return None


def _is_valid_operator_request() -> tuple[bool, str | None]:
    admin_key = request.headers.get("X-Admin-Key", "")
    expected_admin = current_app.config["ADMIN_API_KEY"]
    if admin_key and expected_admin and hmac.compare_digest(admin_key, expected_admin):
        return True, "api-key-admin"

    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        claims = verify_operator_token(token)
        if claims:
            return True, str(claims.get("sub", "operator"))

    return False, None


def require_device_auth(fn):
    """Require valid X-Device-Key header on telemetry ingestion endpoints."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        provided = request.headers.get("X-Device-Key", "")
        expected = current_app.config["DEVICE_INGEST_KEY"]
        if not provided or not expected or not hmac.compare_digest(provided, expected):
            return (
                jsonify(
                    {
                        "error": "UNAUTHORIZED_DEVICE",
                        "message": "Valid X-Device-Key header is required for telemetry ingestion.",
                    }
                ),
                401,
            )
        return fn(*args, **kwargs)

    return wrapper


def require_operator_auth(fn):
    """Require valid operator Bearer token or X-Admin-Key for protected actions."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        ok, actor = _is_valid_operator_request()
        if not ok:
            return (
                jsonify(
                    {
                        "error": "UNAUTHORIZED",
                        "message": "Authentication required. Sign in as an operator or provide a valid X-Admin-Key.",
                    }
                ),
                401,
            )
        g.current_operator = actor
        return fn(*args, **kwargs)

    return wrapper


def require_read_auth(fn):
    """Enforce operator authentication on telemetry/history reads when REQUIRE_READ_AUTH=True."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_app.config.get("REQUIRE_READ_AUTH", False):
            return fn(*args, **kwargs)
        ok, actor = _is_valid_operator_request()
        if not ok:
            return (
                jsonify(
                    {
                        "error": "UNAUTHORIZED",
                        "message": "Operator sign-in is required to access device telemetry and reports.",
                    }
                ),
                401,
            )
        g.current_operator = actor
        return fn(*args, **kwargs)

    return wrapper


def require_device_or_operator_read(fn):
    """Allow simulator state sync using either X-Device-Key or operator credentials when read auth is enabled."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_app.config.get("REQUIRE_READ_AUTH", False):
            return fn(*args, **kwargs)
        ok, actor = _is_valid_operator_request()
        if ok:
            g.current_operator = actor
            return fn(*args, **kwargs)
        provided = request.headers.get("X-Device-Key", "")
        expected = current_app.config["DEVICE_INGEST_KEY"]
        if provided and expected and hmac.compare_digest(provided, expected):
            return fn(*args, **kwargs)
        return (
            jsonify(
                {
                    "error": "UNAUTHORIZED",
                    "message": "Valid operator token or X-Device-Key is required.",
                }
            ),
            401,
        )

    return wrapper
