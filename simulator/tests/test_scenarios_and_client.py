"""Automated tests for Virtual Arduino scenarios, retry/recovery, and live HTTP pipeline."""

from datetime import datetime, timedelta, timezone
import sys
import threading
from pathlib import Path
import pytest
import requests
from werkzeug.serving import make_server

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_ROOT = PROJECT_ROOT / "backend"
for p in (str(PROJECT_ROOT), str(BACKEND_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

from app import create_app
from app.config import Config
from app.extensions import db
from simulator.config import SimulatorConfig
from simulator.scenarios import ALL_SCENARIOS, ScenarioEngine
from simulator.virtual_arduino import VirtualArduinoClient


def test_all_13_scenarios_generate_realistic_data():
    engine = ScenarioEngine(device_id="retroguard-demo-001")
    assert len(ALL_SCENARIOS) == 13

    # Normal produces fluctuating values (not identical constants)
    n1 = engine.generate("normal").payload
    n2 = engine.generate("normal").payload
    assert n1["source"] == "simulator"
    assert n1["sample_id"] != n2["sample_id"]
    assert (n1["voltage"], n1["current"], n1["vibration"]) != (n2["voltage"], n2["current"], n2["vibration"])

    # Overvoltage / Undervoltage / Overcurrent / Overheating / Vibration / Multiple
    ov = engine.generate("overvoltage").payload
    assert ov["voltage"] > 5.6

    uv = engine.generate("undervoltage").payload
    assert uv["voltage"] < 4.3

    oc = engine.generate("overcurrent").payload
    assert oc["current"] > 0.85

    # Overheating ramps smoothly rather than jumping instantly to target
    oh1 = engine.generate("overheating").payload
    oh2 = engine.generate("overheating").payload
    assert oh2["temperature"] > oh1["temperature"]

    vib = engine.generate("abnormal_vibration").payload
    assert vib["vibration"] >= 0.50

    multi = engine.generate("multiple_abnormalities").payload
    assert multi["voltage"] > 5.6 and multi["current"] > 0.85 and multi["vibration"] >= 0.50

    # Disconnection stops transmission; reconnection restores it
    disc = engine.generate("device_disconnection")
    assert disc.should_transmit is False
    assert disc.payload is None

    reconn = engine.generate("device_reconnection")
    assert reconn.should_transmit is True
    assert reconn.payload["relay_status"] == "ON"

    # Missing sensor data produces at least one None channel
    missing = engine.generate("missing_sensor_data").payload
    assert any(missing[k] is None for k in ("voltage", "current", "temperature", "vibration"))

    # Invalid sensor readings produces out-of-range value
    inv = engine.generate("invalid_sensor_readings").payload
    assert inv["voltage"] < 0 or inv["temperature"] > 200 or inv["vibration"] < 0

    # Gradual deterioration increases load and vibration over steps
    d_first = engine.generate("gradual_deterioration").payload
    for _ in range(10):
        d_last = engine.generate("gradual_deterioration").payload
    assert d_last["current"] > d_first["current"]
    assert d_last["vibration"] > d_first["vibration"]
    assert d_last["temperature"] > d_first["temperature"]

    # Appliance OFF drops current to 0 and relay_status to OFF
    off = engine.generate("appliance_off").payload
    assert off["relay_status"] == "OFF"
    assert off["current"] == 0.0

    # Manual overrides apply cleanly
    ov_frame = engine.generate("normal", overrides={"voltage": 5.42, "temperature": 41.5}).payload
    assert ov_frame["voltage"] == 5.42
    assert ov_frame["temperature"] == 41.5


@pytest.fixture()
def live_backend(tmp_path):
    """Start a real HTTP Flask server backed by a temporary SQLite file on disk."""
    db_file = tmp_path / "sim_test.db"

    class LiveTestConfig(Config):
        TESTING = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_file.as_posix()}"
        DEVICE_INGEST_KEY = "sim-test-device-key"
        ADMIN_API_KEY = "sim-test-admin-key"
        DEVICE_OFFLINE_TIMEOUT_SECONDS = 5

    app = create_app(config_class=LiveTestConfig, initialize_seed=True)
    server = make_server("127.0.0.1", 0, app)
    port = server.server_port
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    base_url = f"http://127.0.0.1:{port}"
    yield base_url, db_file, LiveTestConfig

    server.shutdown()
    thread.join(timeout=3)
    with app.app_context():
        db.session.remove()
        db.engine.dispose()


def test_end_to_end_http_simulator_pipeline_and_restart_persistence(live_backend):
    base_url, db_file, cfg_cls = live_backend
    admin_headers = {"X-Admin-Key": cfg_cls.ADMIN_API_KEY}

    sim_cfg = SimulatorConfig(
        backend_url=base_url,
        device_id="retroguard-demo-001",
        device_ingest_key=cfg_cls.DEVICE_INGEST_KEY,
        interval_seconds=0.3,
        request_timeout_seconds=3.0,
        max_retries=2,
        max_reconnect_backoff_seconds=1.0,
    )
    client = VirtualArduinoClient(config=sim_cfg, mode="auto")

    try:
        # 1. Normal samples over real HTTP -> normal health, power & energy computed
        for _ in range(3):
            res = client.run_once()
            assert res["status"] == "accepted"
            assert res["http_status"] == 201

        health = requests.get(f"{base_url}/api/v1/devices/retroguard-demo-001/health", timeout=3).json()
        assert health["health_status"] == "normal"
        assert health["health_score"] >= 85.0

        # 2. Duplicate retry safety: re-sending exact same payload returns 409 and does not double-count energy
        last_payload = res["payload"]
        energy_before = requests.get(f"{base_url}/api/v1/devices/retroguard-demo-001/energy", timeout=3).json()["total"]["energy_wh"]
        outcome, code, _ = client.send_payload_with_retry(last_payload)
        assert outcome == "duplicate" and code == 409
        energy_after = requests.get(f"{base_url}/api/v1/devices/retroguard-demo-001/energy", timeout=3).json()["total"]["energy_wh"]
        assert energy_after == energy_before

        # 3. Switch backend simulator scenario -> overheating -> deduplicated alert triggered
        assert requests.post(
            f"{base_url}/api/v1/simulator/scenario",
            headers=admin_headers,
            json={"scenario": "overheating"},
            timeout=3,
        ).status_code == 200

        for _ in range(6):
            res_oh = client.run_once()
            assert res_oh["scenario"] == "overheating"

        alerts = requests.get(
            f"{base_url}/api/v1/alerts?device_id=retroguard-demo-001&status=active",
            timeout=3,
        ).json()["alerts"]
        overheat = [a for a in alerts if a["alert_type"] == "overheating"]
        assert len(overheat) == 1
        assert overheat[0]["occurrence_count"] >= 2

        # 4. Simulated relay OFF + manual override via /simulator/control
        assert requests.post(
            f"{base_url}/api/v1/simulator/control",
            headers=admin_headers,
            json={"relay_status": "OFF", "overrides": {"temperature": 31.0}},
            timeout=3,
        ).status_code == 200
        # Switch scenario back to normal so relay OFF operates in normal standby
        assert requests.post(
            f"{base_url}/api/v1/simulator/scenario",
            headers=admin_headers,
            json={"scenario": "normal", "keep_overrides": True},
            timeout=3,
        ).status_code == 200
        res_off = client.run_once()
        assert res_off["payload"]["relay_status"] == "OFF"
        assert res_off["payload"]["current"] == 0.0

        # Overheating alert auto-resolved once temperature cooled back to 31.0 °C
        active_after = requests.get(
            f"{base_url}/api/v1/alerts?device_id=retroguard-demo-001&status=active",
            timeout=3,
        ).json()["alerts"]
        assert not any(a["alert_type"] == "overheating" for a in active_after)

        # 5. Missing & invalid sensor scenarios
        requests.post(
            f"{base_url}/api/v1/simulator/scenario",
            headers=admin_headers,
            json={"scenario": "missing_sensor_data"},
            timeout=3,
        )
        assert client.run_once()["status"] == "accepted"

        requests.post(
            f"{base_url}/api/v1/simulator/scenario",
            headers=admin_headers,
            json={"scenario": "invalid_sensor_readings"},
            timeout=3,
        )
        inv_res = client.run_once()
        assert inv_res["status"] == "rejected_invalid"
        assert inv_res["http_status"] == 422

        # 6. Disconnection scenario skips transmission
        requests.post(
            f"{base_url}/api/v1/simulator/scenario",
            headers=admin_headers,
            json={"scenario": "device_disconnection"},
            timeout=3,
        )
        assert client.run_once()["status"] == "offline_skipped"

        # 7. Physical relay endpoint remains strictly disabled
        phys = requests.post(
            f"{base_url}/api/v1/devices/retroguard-demo-001/relay",
            headers=admin_headers,
            json={"relay_status": "OFF"},
            timeout=3,
        )
        assert phys.status_code == 403
    finally:
        client.close()

    # 8. Verify persistence across backend restart on the same SQLite database file
    app2 = create_app(config_class=cfg_cls, initialize_seed=True)
    server2 = make_server("127.0.0.1", 0, app2)
    port2 = server2.server_port
    thread2 = threading.Thread(target=server2.serve_forever, daemon=True)
    thread2.start()
    try:
        hist = requests.get(f"http://127.0.0.1:{port2}/api/v1/devices/retroguard-demo-001/history?source=simulator", timeout=3).json()
        assert hist["count"] >= 10
        cmds = requests.get(f"http://127.0.0.1:{port2}/api/v1/simulator/commands?device_id=retroguard-demo-001", timeout=3).json()
        assert cmds["count"] >= 4
    finally:
        server2.shutdown()
        thread2.join(timeout=3)
        with app2.app_context():
            db.session.remove()
            db.engine.dispose()


def test_offline_detection_reconnection_and_unreachable_recovery(tmp_path):
    """Verify offline detection, reconnection recovery, and bounded backoff when backend restarts."""
    import time

    db_file = tmp_path / "reconnect_test.db"

    class ReconnectConfig(Config):
        TESTING = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_file.as_posix()}"
        DEVICE_INGEST_KEY = "recon-device-key"
        ADMIN_API_KEY = "recon-admin-key"
        DEVICE_OFFLINE_TIMEOUT_SECONDS = 1

    app1 = create_app(config_class=ReconnectConfig, initialize_seed=True)
    srv1 = make_server("127.0.0.1", 0, app1)
    port = srv1.server_port
    t1 = threading.Thread(target=srv1.serve_forever, daemon=True)
    t1.start()
    base_url = f"http://127.0.0.1:{port}"

    sim_cfg = SimulatorConfig(
        backend_url=base_url,
        device_id="retroguard-demo-001",
        device_ingest_key=ReconnectConfig.DEVICE_INGEST_KEY,
        interval_seconds=0.2,
        request_timeout_seconds=1.5,
        max_retries=2,
        max_reconnect_backoff_seconds=0.5,
    )
    client = VirtualArduinoClient(config=sim_cfg, mode="auto")
    try:
        # Step 1: Online sample
        assert client.run_once()["status"] == "accepted"

        # Step 2: Wait past offline_timeout_seconds (1s) -> backend marks device offline
        time.sleep(1.3)
        status_offline = requests.get(f"{base_url}/api/v1/devices/retroguard-demo-001/status", timeout=3).json()
        assert status_offline["is_online"] is False

        # Step 3: Reconnect -> device becomes online again and resolves offline alert
        client.scenario = "device_reconnection"
        client.sync_with_backend = False
        assert client.run_once()["status"] == "accepted"
        status_online = requests.get(f"{base_url}/api/v1/devices/retroguard-demo-001/status", timeout=3).json()
        assert status_online["is_online"] is True

        # Step 4: Simulate backend crash/stop -> client handles unreachable gracefully
        srv1.shutdown()
        t1.join(timeout=3)
        with app1.app_context():
            db.session.remove()
            db.engine.dispose()

        down_res = client.run_once()
        assert down_res["status"] == "unreachable"
        assert client.stats.consecutive_failures >= 1

        # Step 5: Restart backend on same port -> client recovers automatically
        app2 = create_app(config_class=ReconnectConfig, initialize_seed=True)
        srv2 = make_server("127.0.0.1", port, app2)
        t2 = threading.Thread(target=srv2.serve_forever, daemon=True)
        t2.start()
        try:
            up_res = client.run_once()
            assert up_res["status"] == "accepted"
            assert client.stats.consecutive_failures == 0
        finally:
            srv2.shutdown()
            t2.join(timeout=3)
            with app2.app_context():
                db.session.remove()
                db.engine.dispose()
    finally:
        client.close()


def test_cloud_env_isolation_and_wake_backend(tmp_path, monkeypatch):
    cloud_env = tmp_path / ".env.cloud"
    cloud_env.write_text(
        "SIMULATOR_BACKEND_URL=https://retroguard-backend.onrender.com\n"
        "SIMULATOR_DEVICE_ID=retroguard-demo-001\n"
        "DEVICE_INGEST_KEY=cloud-secret-placeholder\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("SIMULATOR_REQUEST_TIMEOUT_SECONDS", raising=False)
    monkeypatch.delenv("SIMULATOR_MAX_RETRIES", raising=False)

    cfg = SimulatorConfig.from_env(str(cloud_env))
    assert cfg.backend_url == "https://retroguard-backend.onrender.com"
    assert cfg.request_timeout_seconds == 20.0
    assert cfg.max_retries == 4
    assert cfg.device_ingest_key == "cloud-secret-placeholder"

    # Unreachable backend wake_backend returns False cleanly without crashing
    bad_cfg = SimulatorConfig(backend_url="http://127.0.0.1:1", request_timeout_seconds=0.3, max_retries=1)
    c = VirtualArduinoClient(config=bad_cfg)
    try:
        assert c.wake_backend() is False
    finally:
        c.close()


def test_20_consecutive_on_off_transitions_and_fast_wakeup(tmp_path):
    """Verify 20 consecutive ON/OFF transitions wake the simulator early instead of blocking 2.0s per toggle."""
    import time

    db_file = tmp_path / "toggle20.db"

    class ToggleConfig(Config):
        TESTING = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_file.as_posix()}"
        DEVICE_INGEST_KEY = "toggle-device-key"
        ADMIN_API_KEY = "toggle-admin-key"

    app = create_app(config_class=ToggleConfig, initialize_seed=True)
    srv = make_server("127.0.0.1", 0, app, threaded=True)
    port = srv.server_port
    srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
    srv_thread.start()
    base_url = f"http://127.0.0.1:{port}"

    sim_cfg = SimulatorConfig(
        backend_url=base_url,
        device_id="retroguard-demo-001",
        device_ingest_key=ToggleConfig.DEVICE_INGEST_KEY,
        interval_seconds=2.0,
        command_poll_interval_seconds=0.2,
        request_timeout_seconds=2.0,
        max_retries=2,
    )
    sim_client = VirtualArduinoClient(config=sim_cfg, mode="auto")
    sim_thread = threading.Thread(target=sim_client.run_loop, daemon=True)
    sim_thread.start()

    try:
        login = requests.post(
            f"{base_url}/api/v1/auth/login",
            json={"username": ToggleConfig.OPERATOR_USERNAME, "password": ToggleConfig.OPERATOR_PASSWORD},
            timeout=3,
        ).json()
        op_headers = {"Authorization": f"Bearer {login['access_token']}"}

        # Ensure simulator has transmitted at least 1 baseline ON frame
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            snap = requests.get(f"{base_url}/api/v1/devices/retroguard-demo-001/live-snapshot", headers=op_headers, timeout=3).json()
            if snap["latest"]["has_data"]:
                break
            time.sleep(0.05)

        total_sync_times = []
        for step in range(20):
            target = "OFF" if step % 2 == 0 else "ON"
            t0 = time.perf_counter()
            ctrl = requests.post(
                f"{base_url}/api/v1/simulator/control",
                headers=op_headers,
                json={"device_id": "retroguard-demo-001", "relay_status": target},
                timeout=3,
            )
            assert ctrl.status_code == 200
            assert ctrl.json()["simulator"]["relay_status"] == target

            acked = False
            ack_deadline = time.monotonic() + 2.5
            while time.monotonic() < ack_deadline:
                snap = requests.get(
                    f"{base_url}/api/v1/devices/retroguard-demo-001/live-snapshot?source=simulator",
                    headers=op_headers,
                    timeout=3,
                ).json()
                reading = snap["latest"]["reading"]
                if (
                    snap["device"]["last_relay_status"] == target
                    and reading is not None
                    and reading["relay_status"] == target
                ):
                    if target == "OFF":
                        assert reading["current"] == 0.0
                        assert reading["power_w"] == 0.0
                    else:
                        assert reading["current"] > 0.0
                        assert reading["power_w"] > 0.0
                    acked = True
                    break
                time.sleep(0.05)
            assert acked is True, f"Transition #{step + 1} to {target} did not synchronize within 2.5s"
            total_sync_times.append(time.perf_counter() - t0)

        avg_sync = sum(total_sync_times) / len(total_sync_times)
        # Early wakeup must beat full 2.0s interval easily
        assert avg_sync < 0.75
    finally:
        sim_client.request_stop()
        sim_thread.join(timeout=4)
        srv.shutdown()
        srv_thread.join(timeout=3)
        with app.app_context():
            db.session.remove()
            db.engine.dispose()


