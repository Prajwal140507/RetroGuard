"""Pytest fixtures for RetroGuard backend tests."""

import sys
from pathlib import Path
import pytest

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app import create_app
from app.config import TestingConfig
from app.extensions import db


@pytest.fixture()
def app():
    test_app = create_app(config_class=TestingConfig, initialize_seed=True)
    yield test_app
    with test_app.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def device_headers():
    return {"X-Device-Key": TestingConfig.DEVICE_INGEST_KEY}


@pytest.fixture()
def operator_headers(client):
    resp = client.post(
        "/api/v1/auth/login",
        json={
            "username": TestingConfig.OPERATOR_USERNAME,
            "password": TestingConfig.OPERATOR_PASSWORD,
        },
    )
    assert resp.status_code == 200
    token = resp.get_json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
