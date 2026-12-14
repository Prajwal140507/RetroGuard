"""Automated tests for health scoring, alert deduplication, offline detection, auth, and simulator control."""

from datetime import datetime, timedelta, timezone


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def test_authentication_and_safety_boundaries(client):
    # Unauthenticated telemetry rejected
    r_no_key = client.post("/api/v1/telemetry", json={})
    assert r_no_key.status_code == 401

    # Unauthenticated protected endpoints rejected
    assert client.put("/api/v1/settings", json={"tariff_inr_per_kwh": 9.0}).status_code == 401
    assert client.post("/api/v1/simulator/start", json={}).status_code == 401
    assert client.post("/api/v1/simulator/stop", json={}).status_code == 401
    assert client.post("/api/v1/simulator/scenario", json={"scenario": "normal"}).status_code == 401
    assert client.post("/api/v1/simulator/control", json={"relay_status": "OFF"}).status_code == 401
    assert client.post("/api/v1/alerts/1/acknowledge").status_code == 401


def test_physical_relay_disabled_and_simulator_controls_work(client, operator_headers):
    # Physical relay endpoint must remain disabled (403)
    phys = client.post("/api/v1/devices/retroguard-demo-001/relay", headers=operator_headers, json={"relay_status": "OFF"})
    assert phys.status_code == 403
    assert phys.get_json()["error"] == "PHYSICAL_CONTROL_DISABLED"

    # Simulator control attempting hardware target must also be rejected (403)
    hw_attempt = client.post(
        "/api/v1/simulator/control",
        headers=operator_headers,
        json={"target": "hardware", "relay_status": "OFF"},
    )
    assert hw_attempt.status_code == 403

    # Simulator start/scenario/control/stop work and log commands
    assert client.post("/api/v1/simulator/start", headers=operator_headers, json={"interval_seconds": 1.5}).status_code == 200
    scen = client.post("/api/v1/simulator/scenario", headers=operator_headers, json={"scenario": "overheating"})
    assert scen.status_code == 200
    assert scen.get_json()["simulator"]["scenario"] == "overheating"

    ctrl = client.post("/api/v1/simulator/control", headers=operator_headers, json={"relay_status": "OFF"})
    assert ctrl.status_code == 200
    assert ctrl.get_json()["simulator"]["relay_status"] == "OFF"

    assert client.post("/api/v1/simulator/stop", headers=operator_headers, json={}).status_code == 200

    cmds = client.get("/api/v1/simulator/commands?device_id=retroguard-demo-001").get_json()
    assert cmds["count"] == 4


def test_health_scoring_and_alert_deduplication_and_ack(client, device_headers, operator_headers):
    now = datetime.now(timezone.utc)

    # Fewer than 3 valid samples -> insufficient_data
    client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "h-1",
            "source": "simulator",
            "timestamp": _iso(now - timedelta(seconds=10)),
            "voltage": 5.0,
            "current": 0.25,
            "temperature": 30.0,
            "vibration": 0.06,
            "relay_status": "ON",
        },
    )
    h1 = client.get("/api/v1/devices/retroguard-demo-001/health").get_json()
    assert h1["health_status"] == "insufficient_data"
    assert h1["health_score"] is None

    # Send 3 consecutive overheating + high-vibration frames -> deduplicated alerts (1 per fault type, occurrence_count incremented)
    for idx in range(3):
        client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-demo-001",
                "sample_id": f"fault-{idx}",
                "source": "simulator",
                "timestamp": _iso(now - timedelta(seconds=6 - idx * 2)),
                "voltage": 5.0,
                "current": 0.35,
                "temperature": 52.0 + idx,
                "vibration": 0.62,
                "relay_status": "ON",
            },
        )

    health = client.get("/api/v1/devices/retroguard-demo-001/health").get_json()
    assert health["health_status"] == "critical"
    assert health["health_score"] is not None and health["health_score"] < 60.0
    assert any("configured demonstration threshold" in r for r in health["reasons"])

    alerts_resp = client.get("/api/v1/alerts?device_id=retroguard-demo-001&status=active").get_json()
    overheat_alerts = [a for a in alerts_resp["alerts"] if a["alert_type"] == "overheating"]
    assert len(overheat_alerts) == 1  # Deduplicated!
    assert overheat_alerts[0]["occurrence_count"] == 3

    # Acknowledge the overheating alert
    alert_id = overheat_alerts[0]["id"]
    ack = client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=operator_headers)
    assert ack.status_code == 200
    assert ack.get_json()["alert"]["acknowledged"] is True

    # Normal reading resolves active overheating & vibration alerts
    client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "recover-1",
            "source": "simulator",
            "timestamp": _iso(now),
            "voltage": 5.0,
            "current": 0.25,
            "temperature": 31.0,
            "vibration": 0.06,
            "relay_status": "ON",
        },
    )
    active_after = client.get("/api/v1/alerts?device_id=retroguard-demo-001&status=active").get_json()
    assert all(a["alert_type"] not in {"overheating", "abnormal_vibration"} for a in active_after["alerts"])


def test_device_offline_detection_and_settings_update(client, device_headers, operator_headers):
    # Update settings tariff and offline timeout
    upd = client.put(
        "/api/v1/settings",
        headers=operator_headers,
        json={
            "device_id": "retroguard-demo-001",
            "tariff_inr_per_kwh": 8.25,
            "offline_timeout_seconds": 10,
        },
    )
    assert upd.status_code == 200
    assert upd.get_json()["settings"]["tariff_inr_per_kwh"] == 8.25

    # Ingest an old reading (60s ago) -> triggers offline detection when status/latest queried
    old_ts = datetime.now(timezone.utc) - timedelta(seconds=60)
    client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "stale-1",
            "source": "simulator",
            "timestamp": _iso(old_ts),
            "voltage": 5.0,
            "current": 0.25,
            "temperature": 29.5,
            "vibration": 0.08,
            "relay_status": "ON",
        },
    )

    status_resp = client.get("/api/v1/devices/retroguard-demo-001/status").get_json()
    assert status_resp["is_online"] is False

    latest_resp = client.get("/api/v1/devices/retroguard-demo-001/latest").get_json()
    assert latest_resp["is_live"] is False
    assert latest_resp["is_stale"] is True

    offline_alerts = client.get("/api/v1/alerts?device_id=retroguard-demo-001&status=active").get_json()["alerts"]
    assert any(a["alert_type"] == "device_offline" for a in offline_alerts)


def test_production_safety_blocks_default_credentials(monkeypatch):
    import pytest
    from app.config import Config

    monkeypatch.setenv("FLASK_ENV", "production")
    monkeypatch.delenv("SECRET_KEY", raising=False)
    with pytest.raises(RuntimeError, match="Production startup blocked"):
        Config.validate_production_safety()


def test_require_read_auth_protects_telemetry_and_allows_authenticated_access(
    app, client, device_headers, operator_headers
):
    from app.config import _normalize_database_url

    assert _normalize_database_url("postgres://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert _normalize_database_url("postgresql://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"

    app.config["REQUIRE_READ_AUTH"] = True

    # Health remains public for Render health checks
    assert client.get("/api/v1/health").status_code == 200

    # Private telemetry, history, alerts, reports, and simulator state blocked without auth
    assert client.get("/api/v1/devices").status_code == 401
    assert client.get("/api/v1/devices/retroguard-demo-001/latest").status_code == 401
    assert client.get("/api/v1/devices/retroguard-demo-001/report.pdf").status_code == 401
    assert client.get("/api/v1/alerts").status_code == 401
    assert client.get("/api/v1/simulator/state").status_code == 401

    # Virtual Arduino can still sync simulator state using X-Device-Key
    assert client.get("/api/v1/simulator/state", headers=device_headers).status_code == 200

    # Signed-in operator can access all read endpoints cleanly
    assert client.get("/api/v1/devices", headers=operator_headers).status_code == 200
    assert client.get("/api/v1/devices/retroguard-demo-001/latest", headers=operator_headers).status_code == 200
    assert client.get("/api/v1/alerts", headers=operator_headers).status_code == 200


def test_hardware_and_demo_strict_isolation(client, device_headers, operator_headers):
    # Both demo and hardware devices are cleanly registered and separated
    devices = client.get("/api/v1/devices", headers=operator_headers).get_json()["devices"]
    by_id = {d["id"]: d for d in devices}
    assert "retroguard-demo-001" in by_id
    assert by_id["retroguard-demo-001"]["source_type"] == "simulator"
    assert by_id["retroguard-demo-001"]["is_demo"] is True
    assert "retroguard-hw-001" in by_id
    assert by_id["retroguard-hw-001"]["source_type"] == "hardware"
    assert by_id["retroguard-hw-001"]["is_demo"] is False

    # Simulator controls must reject hardware devices (403 SIMULATOR_HARDWARE_ISOLATION)
    for method, path, payload in [
        ("get", "/api/v1/simulator/state?device_id=retroguard-hw-001", None),
        ("post", "/api/v1/simulator/start", {"device_id": "retroguard-hw-001"}),
        ("post", "/api/v1/simulator/scenario", {"device_id": "retroguard-hw-001", "scenario": "overvoltage"}),
        ("post", "/api/v1/simulator/control", {"device_id": "retroguard-hw-001", "relay_status": "OFF"}),
    ]:
        resp = getattr(client, method)(path, headers=operator_headers, json=payload)
        assert resp.status_code == 403
        assert resp.get_json()["error"] == "SIMULATOR_HARDWARE_ISOLATION"

    # Cross-source telemetry injection is rejected cleanly
    bad_hw_on_demo = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "cross-1",
            "source": "hardware",
            "timestamp": "2026-12-12T10:00:00Z",
            "voltage": 5.0,
            "current": 0.25,
            "temperature": 29.0,
            "vibration": 0.05,
            "relay_status": "ON",
        },
    )
    assert bad_hw_on_demo.status_code == 400

    bad_sim_on_hw = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "cross-2",
            "source": "simulator",
            "timestamp": "2026-12-12T10:00:02Z",
            "voltage": 5.0,
            "current": 0.25,
            "temperature": 29.0,
            "vibration": 0.05,
            "relay_status": "ON",
        },
    )
    assert bad_sim_on_hw.status_code == 400

    # Valid demo fault does not pollute hardware alerts or energy or latest reading
    client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "iso-demo-fault",
            "source": "simulator",
            "timestamp": "2026-12-12T10:01:00Z",
            "voltage": 6.4,
            "current": 0.3,
            "temperature": 31.0,
            "vibration": 0.08,
            "relay_status": "ON",
        },
    )
    hw_alerts = client.get("/api/v1/alerts?device_id=retroguard-hw-001&source=hardware", headers=operator_headers).get_json()
    assert hw_alerts["count"] == 0
    assert hw_alerts["unacknowledged_active_count"] == 0
    hw_latest = client.get("/api/v1/devices/retroguard-hw-001/latest?source=hardware", headers=operator_headers).get_json()
    assert hw_latest["has_data"] is False

    # Lightweight live-snapshot returns simulator block only for demo devices, never hardware
    demo_snap = client.get(
        "/api/v1/devices/retroguard-demo-001/live-snapshot?source=simulator",
        headers=operator_headers,
    )
    assert demo_snap.status_code == 200
    assert demo_snap.get_json()["simulator"]["device_id"] == "retroguard-demo-001"

    hw_snap = client.get(
        "/api/v1/devices/retroguard-hw-001/live-snapshot?source=hardware",
        headers=operator_headers,
    )
    assert hw_snap.status_code == 200
    assert hw_snap.get_json()["simulator"] is None


def test_hardware_unpowered_and_6v_profile_analytics(client, device_headers, operator_headers):
    """Unpowered 1.02 V hardware readings must not score 100/100 or fault, and 6V hardware profile stays separate."""
    now = datetime.now(timezone.utc)

    # Verify retroguard-hw-001 received preliminary 6V defaults while retroguard-demo-001 kept 5V defaults
    hw_settings = client.get("/api/v1/settings?device_id=retroguard-hw-001", headers=operator_headers).get_json()
    demo_settings = client.get("/api/v1/settings?device_id=retroguard-demo-001", headers=operator_headers).get_json()
    assert hw_settings["thresholds"]["overvoltage_v"] == 6.8
    assert hw_settings["thresholds"]["idle_current_threshold_a"] == 0.01
    assert demo_settings["thresholds"]["overvoltage_v"] == 5.6
    assert demo_settings["thresholds"]["idle_current_threshold_a"] == 0.05

    # Stream 3 unpowered hardware frames (1.02 V, 0.000 A, 27.2 C, 0.004 g, relay UNKNOWN)
    for idx in range(3):
        res = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-hw-001",
                "sample_id": f"hw-unpow-{idx}",
                "source": "hardware",
                "timestamp": _iso(now - timedelta(seconds=6 - idx * 2)),
                "voltage": 1.02,
                "current": 0.0,
                "temperature": 27.2,
                "vibration": 0.004,
                "relay_status": "UNKNOWN",
            },
        )
        assert res.status_code == 201
        reading = res.get_json()["reading"]
        assert reading["relay_status"] == "UNKNOWN"
        assert reading["operating_status"] == "STANDBY"

    hw_health = client.get("/api/v1/devices/retroguard-hw-001/health?source=hardware", headers=operator_headers).get_json()
    assert hw_health["health_score"] is None
    assert hw_health["health_status"] == "insufficient_data"
    assert hw_health["health_label"] == "Unpowered / Standby Baseline"

    # Unpowered hardware must NOT generate critical threshold faults or simulator-AI alerts
    hw_alerts = client.get(
        "/api/v1/alerts?device_id=retroguard-hw-001&source=hardware&status=active",
        headers=operator_headers,
    ).get_json()
    assert all(a["alert_type"] != "ai_anomaly" for a in hw_alerts["alerts"])
    assert all(a["severity"] != "critical" for a in hw_alerts["alerts"])

    # Stream 5 steady nominal 6V Motor ON hardware readings (5.92 V, 0.0416 A)
    for idx in range(5):
        res = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-hw-001",
                "sample_id": f"hw-6v-run-{idx}",
                "source": "hardware",
                "timestamp": _iso(now + timedelta(seconds=2 + idx * 2)),
                "voltage": 5.92,
                "current": 0.0416,
                "temperature": 27.4,
                "vibration": 0.065,
                "relay_status": "UNKNOWN",
            },
        )
        assert res.status_code == 201
        assert res.get_json()["reading"]["operating_status"] == "RUNNING"

    # Default window includes the 1.02V -> 5.92V step transition (voltage variance > 0.25V)
    hw_transition_health = client.get(
        "/api/v1/devices/retroguard-hw-001/health?source=hardware",
        headers=operator_headers,
    ).get_json()
    assert hw_transition_health["health_status"] == "attention_required"

    # Steady-state 5-sample window reflects healthy 6V operation
    hw_run_health = client.get(
        "/api/v1/devices/retroguard-hw-001/health?source=hardware&window=5",
        headers=operator_headers,
    ).get_json()
    assert hw_run_health["health_status"] == "normal"
    assert hw_run_health["health_score"] is not None and hw_run_health["health_score"] >= 90.0

    # Powered 6V rail with zero motor load -> IDLE + Idle Baseline (resilient to trailing partial frame)
    for idx in range(3):
        idle_res = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-hw-idle",
                "sample_id": f"hw-6v-idle-{idx}",
                "source": "hardware",
                "timestamp": _iso(now + timedelta(seconds=idx * 2)),
                "voltage": 6.0,
                "current": 0.0,
                "temperature": 27.0,
                "vibration": 0.002,
                "relay_status": "UNKNOWN",
            },
        )
        assert idle_res.status_code == 201
        assert idle_res.get_json()["reading"]["operating_status"] == "IDLE"

    partial_idle_res = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-idle",
            "sample_id": "hw-6v-idle-partial",
            "source": "hardware",
            "timestamp": _iso(now + timedelta(seconds=6)),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": None,
            "vibration": None,
            "relay_status": "UNKNOWN",
        },
    )
    assert partial_idle_res.status_code == 201
    assert partial_idle_res.get_json()["reading"]["operating_status"] == "IDLE"

    idle_health = client.get(
        "/api/v1/devices/retroguard-hw-idle/health?source=hardware",
        headers=operator_headers,
    ).get_json()
    assert idle_health["health_score"] is None
    assert idle_health["health_status"] == "insufficient_data"
    assert idle_health["health_label"] == "Idle Baseline (No Motor Load)"

    # Explicit operator update to retroguard-hw-001 settings persists & keeps retroguard-demo-001 isolated
    upd_res = client.put(
        "/api/v1/settings",
        headers=operator_headers,
        json={
            "device_id": "retroguard-hw-001",
            "thresholds": {
                "overvoltage_v": 7.1,
                "undervoltage_v": 4.9,
                "overcurrent_a": 0.4,
                "idle_current_threshold_a": 0.012,
                "overtemperature_c": 46.0,
                "vibration_warning_g": 0.25,
                "vibration_critical_g": 0.5,
            },
        },
    )
    assert upd_res.status_code == 200
    assert upd_res.get_json()["settings"]["thresholds"]["overvoltage_v"] == 7.1
    assert upd_res.get_json()["settings"]["thresholds"]["idle_current_threshold_a"] == 0.012

    hw_after = client.get("/api/v1/settings?device_id=retroguard-hw-001", headers=operator_headers).get_json()
    demo_after = client.get("/api/v1/settings?device_id=retroguard-demo-001", headers=operator_headers).get_json()
    assert hw_after["thresholds"]["overvoltage_v"] == 7.1
    assert hw_after["thresholds"]["idle_current_threshold_a"] == 0.012
    assert demo_after["thresholds"]["overvoltage_v"] == 5.6
    assert demo_after["thresholds"]["idle_current_threshold_a"] == 0.05


def test_hardware_offline_alert_generation_and_auto_resolution(client, device_headers, operator_headers):
    """Verify device_offline alert triggers when stale and auto-resolves when 6V IDLE telemetry resumes."""
    stale_ts = datetime.now(timezone.utc) - timedelta(seconds=60)
    res_old = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-offline-old-1",
            "source": "hardware",
            "timestamp": _iso(stale_ts),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": 26.8,
            "vibration": 0.003,
            "relay_status": "UNKNOWN",
        },
    )
    assert res_old.status_code == 201

    # Querying device status/snapshot past offline_timeout_seconds triggers offline state + alert
    status_off = client.get("/api/v1/devices/retroguard-hw-001/status", headers=operator_headers).get_json()
    assert status_off["is_online"] is False

    active_alerts = client.get(
        "/api/v1/alerts?device_id=retroguard-hw-001&source=hardware&status=active",
        headers=operator_headers,
    ).get_json()["alerts"]
    offline_active = [a for a in active_alerts if a["alert_type"] == "device_offline"]
    assert len(offline_active) == 1
    assert offline_active[0]["severity"] == "critical"

    # Fresh 6.00 V IDLE hardware telemetry arrives after reconnect -> auto-resolves device_offline alert
    now = datetime.now(timezone.utc)
    res_rec = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-reconn-idle-1",
            "source": "hardware",
            "timestamp": _iso(now),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": 26.8,
            "vibration": 0.003,
            "relay_status": "UNKNOWN",
        },
    )
    assert res_rec.status_code == 201
    assert res_rec.get_json()["reading"]["operating_status"] == "IDLE"

    status_on = client.get("/api/v1/devices/retroguard-hw-001/status", headers=operator_headers).get_json()
    assert status_on["is_online"] is True

    active_after = client.get(
        "/api/v1/alerts?device_id=retroguard-hw-001&source=hardware&status=active",
        headers=operator_headers,
    ).get_json()["alerts"]
    assert not any(a["alert_type"] == "device_offline" for a in active_after)

    resolved_after = client.get(
        "/api/v1/alerts?device_id=retroguard-hw-001&source=hardware&status=resolved",
        headers=operator_headers,
    ).get_json()["alerts"]
    offline_resolved = [a for a in resolved_after if a["alert_type"] == "device_offline"]
    assert len(offline_resolved) == 1
    assert offline_resolved[0]["resolved_at"] is not None


def test_hardware_dry_run_command_flow_security_and_isolation(app, client, device_headers, operator_headers):
    """Verify dry-run auth, Demo isolation, dedup, telemetry delivery, ACK separation, and TTL expiry."""
    # Physical relay lock stays enforced (403)
    assert (
        client.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers=operator_headers,
            json={"relay_status": "ON"},
        ).status_code
        == 403
    )

    # Unauthenticated dry-run fails with 401
    assert (
        client.post(
            "/api/v1/devices/retroguard-hw-001/relay/dry-run",
            json={"desired_state": "ON"},
        ).status_code
        == 401
    )

    # Demo simulator device rejected from hardware dry-run commands (403)
    iso_res = client.post(
        "/api/v1/devices/retroguard-demo-001/relay/dry-run",
        headers=operator_headers,
        json={"desired_state": "ON"},
    )
    assert iso_res.status_code == 403
    assert iso_res.get_json()["error"] == "SIMULATOR_HARDWARE_ISOLATION"

    # Enqueue Dry-Run ON command for retroguard-hw-001
    q_res = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/dry-run",
        headers=operator_headers,
        json={"desired_state": "ON", "client_request_id": "req-dry-1", "ttl_seconds": 20},
    )
    assert q_res.status_code == 202
    cmd_on = q_res.get_json()["command"]
    assert cmd_on["command_mode"] == "dry_run"
    assert cmd_on["physical_actuation"] is False
    assert cmd_on["physical_confirmed_state"] == "UNKNOWN"
    assert cmd_on["status"] == "requested"

    # Duplicate request / identical active state returns deduplicated 200 without creating a second command
    dup_res = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/dry-run",
        headers=operator_headers,
        json={"desired_state": "ON", "client_request_id": "req-dry-1"},
    )
    assert dup_res.status_code == 200
    assert dup_res.get_json()["deduplicated"] is True
    assert dup_res.get_json()["command"]["command_id"] == cmd_on["command_id"]

    # Superseding with OFF marks ON superseded and creates OFF requested
    off_res = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/dry-run",
        headers=operator_headers,
        json={"desired_state": "OFF", "ttl_seconds": 20},
    )
    assert off_res.status_code == 202
    cmd_off = off_res.get_json()["command"]
    assert cmd_off["requested_state"] == "OFF"

    # Hardware telemetry POST piggybacks pending_command and transitions status -> delivered
    now = datetime.now(timezone.utc)
    tel_res = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-dryrun-tel-1",
            "source": "hardware",
            "timestamp": _iso(now),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": 26.8,
            "vibration": 0.003,
            "relay_status": "UNKNOWN",
        },
    )
    assert tel_res.status_code == 201
    tel_raw = tel_res.get_data(as_text=True)
    pending_offset = tel_raw.find('"pending_command"')
    assert 0 <= pending_offset < 350, f"pending_command appeared too late at offset {pending_offset}"
    tel_json = tel_res.get_json()
    assert tel_json["physical_relay_control_enabled"] is False
    assert tel_json["pending_command"]["command_id"] == cmd_off["command_id"]
    assert tel_json["pending_command"]["command_mode"] == "dry_run"
    assert tel_json["pending_command"]["physical_actuation"] is False

    # ACK endpoint requires X-Device-Key (401 without device key)
    assert (
        client.post(
            "/api/v1/devices/retroguard-hw-001/relay/ack",
            headers=operator_headers,
            json={"command_id": cmd_off["command_id"], "status": "acknowledged"},
        ).status_code
        == 401
    )

    # Device ACK completes dry-run while preserving physical_confirmed_state = UNKNOWN
    ack_res = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/ack",
        headers=device_headers,
        json={
            "command_id": cmd_off["command_id"],
            "status": "acknowledged",
            "dry_run": True,
            "physical_relay_state": "OFF",
            "note": "Dry-run ACK test",
        },
    )
    assert ack_res.status_code == 200
    acked_cmd = ack_res.get_json()["command"]
    assert acked_cmd["status"] == "acknowledged"
    assert acked_cmd["physical_actuation"] is False
    assert acked_cmd["physical_confirmed_state"] == "UNKNOWN"

    # Duplicate ACK is idempotent
    dup_ack = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/ack",
        headers=device_headers,
        json={"command_id": cmd_off["command_id"], "status": "acknowledged"},
    )
    assert dup_ack.status_code == 200
    assert dup_ack.get_json()["already_acknowledged"] is True

    # Stale expired command cannot be ACKed (409 COMMAND_EXPIRED)
    exp_q = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/dry-run",
        headers=operator_headers,
        json={"desired_state": "ON", "ttl_seconds": 10},
    )
    assert exp_q.status_code == 202
    exp_cmd_id = exp_q.get_json()["command"]["command_id"]

    with app.app_context():
        from app.extensions import db
        from app.models import HardwareRelayCommand

        row = HardwareRelayCommand.query.filter_by(command_id=exp_cmd_id).first()
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.session.commit()

    stale_ack = client.post(
        "/api/v1/devices/retroguard-hw-001/relay/ack",
        headers=device_headers,
        json={"command_id": exp_cmd_id, "status": "acknowledged"},
    )
    assert stale_ack.status_code == 409
    assert stale_ack.get_json()["error"] == "COMMAND_EXPIRED"


def test_gated_physical_relay_flow_emergency_stop_and_lock_enforcement(app, client, device_headers, operator_headers):
    """Verify physical control stays locked by default and obeys emergency OFF + contact separation when armed."""
    # Default config keeps physical control locked (403)
    assert app.config["ALLOW_PHYSICAL_RELAY_CONTROL"] is False
    locked_res = client.post(
        "/api/v1/devices/retroguard-hw-001/relay",
        headers=operator_headers,
        json={"desired_state": "ON"},
    )
    assert locked_res.status_code == 403
    assert locked_res.get_json()["error"] == "PHYSICAL_CONTROL_DISABLED"

    # Simulate instructor-approved test unlock in memory only
    app.config["ALLOW_PHYSICAL_RELAY_CONTROL"] = True
    try:
        # Simulator devices remain strictly isolated (403)
        demo_block = client.post(
            "/api/v1/devices/retroguard-demo-001/relay",
            headers=operator_headers,
            json={"desired_state": "ON"},
        )
        assert demo_block.status_code == 403
        assert demo_block.get_json()["error"] == "SIMULATOR_HARDWARE_ISOLATION"

        # Enqueue Physical ON
        on_res = client.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers=operator_headers,
            json={"desired_state": "ON", "ttl_seconds": 15},
        )
        assert on_res.status_code == 202
        on_cmd = on_res.get_json()["command"]
        assert on_cmd["command_mode"] == "physical"

        # Emergency OFF supersedes active ON immediately
        estop_res = client.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers=operator_headers,
            json={"desired_state": "ON", "emergency_stop": True},
        )
        assert estop_res.status_code == 202
        estop_cmd = estop_res.get_json()["command"]
        assert estop_cmd["requested_state"] == "OFF"

        # Hardware telemetry checkout delivers emergency OFF (superseding ON)
        tel = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-hw-001",
                "sample_id": "hw-phys-gate-1",
                "source": "hardware",
                "timestamp": _iso(datetime.now(timezone.utc)),
                "voltage": 6.0,
                "current": 0.0,
                "temperature": 26.8,
                "vibration": 0.003,
                "relay_status": "UNKNOWN",
            },
        )
        assert tel.status_code == 201
        pending = tel.get_json()["pending_command"]
        assert pending["command_id"] == estop_cmd["command_id"]
        assert pending["command_mode"] == "physical"
        assert pending["physical_actuation"] is True

        # ACK without contact feedback keeps status='acknowledged' and physical_confirmed_state='UNKNOWN'
        ack = client.post(
            "/api/v1/devices/retroguard-hw-001/relay/ack",
            headers=device_headers,
            json={
                "command_id": estop_cmd["command_id"],
                "status": "acknowledged",
                "physical_actuation": True,
                "physical_relay_state": "UNKNOWN",
            },
        )
        assert ack.status_code == 200
        assert ack.get_json()["command"]["status"] == "acknowledged"
        assert ack.get_json()["command"]["physical_confirmed_state"] == "UNKNOWN"

        # Rejected ACK (e.g. LOCAL_SAFETY_TRIP) and contact-confirmed ACK behave distinctly
        on2 = client.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers=operator_headers,
            json={"desired_state": "ON", "ttl_seconds": 15},
        ).get_json()["command"]
        rej_ack = client.post(
            "/api/v1/devices/retroguard-hw-001/relay/ack",
            headers=device_headers,
            json={
                "command_id": on2["command_id"],
                "status": "rejected",
                "physical_actuation": False,
                "physical_relay_state": "OFF",
                "note": "Rejected ON: local safety trip latched.",
            },
        )
        assert rej_ack.status_code == 200
        assert rej_ack.get_json()["command"]["status"] == "rejected"
        assert rej_ack.get_json()["command"]["confirmed_at"] is None

        on3 = client.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers=operator_headers,
            json={"desired_state": "ON", "ttl_seconds": 15},
        ).get_json()["command"]
        conf_ack = client.post(
            "/api/v1/devices/retroguard-hw-001/relay/ack",
            headers=device_headers,
            json={
                "command_id": on3["command_id"],
                "status": "acknowledged",
                "physical_actuation": True,
                "physical_relay_state": "ON",
            },
        )
        assert conf_ack.status_code == 200
        assert conf_ack.get_json()["command"]["status"] == "confirmed"
        assert conf_ack.get_json()["command"]["physical_confirmed_state"] == "ON"
        assert conf_ack.get_json()["command"]["confirmed_at"] is not None
    finally:
        app.config["ALLOW_PHYSICAL_RELAY_CONTROL"] = False


def test_option_b_physical_relay_env_resolution_is_fail_closed(monkeypatch, tmp_path):
    """Verify ALLOW_PHYSICAL_RELAY_CONTROL reads env safely, disabled by default and fail-closed."""
    from app import create_app
    from app.config import Config, TestingConfig, resolve_physical_relay_control
    from app.extensions import db

    assert TestingConfig.ALLOW_PHYSICAL_RELAY_CONTROL is False

    # Unset, empty, false, ambiguous, and malformed values all fail closed to False
    for raw_val in (None, "", "   ", "false", "0", "no", "off", "yes", "on", "maybe", "enabled"):
        assert resolve_physical_relay_control(raw_val) is False

    # Only explicit "true" (case-insensitive) or "1" authorizes physical control
    for auth_val in ("true", "TRUE", " True ", "1"):
        assert resolve_physical_relay_control(auth_val) is True

    class IsolatedOptBConfig(Config):
        TESTING = False
        RATELIMIT_ENABLED = False
        AI_AUTO_TRAIN = False
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{(tmp_path / 'optb.db').as_posix()}"

    monkeypatch.setenv("FLASK_ENV", "development")

    # 1. Unset -> disabled by default
    monkeypatch.delenv("ALLOW_PHYSICAL_RELAY_CONTROL", raising=False)
    app_default = create_app(config_class=IsolatedOptBConfig, initialize_seed=True)
    with app_default.test_client() as c:
        h = c.get("/api/v1/health")
        assert h.status_code == 200
        assert h.get_json()["physical_relay_control_enabled"] is False
    with app_default.app_context():
        db.session.remove()
        db.engine.dispose()

    # 2. Malformed value -> fails closed
    monkeypatch.setenv("ALLOW_PHYSICAL_RELAY_CONTROL", "unexpected-value")
    app_bad = create_app(config_class=IsolatedOptBConfig, initialize_seed=True)
    with app_bad.test_client() as c:
        h = c.get("/api/v1/health")
        assert h.status_code == 200
        assert h.get_json()["physical_relay_control_enabled"] is False
        op_tok = c.post(
            "/api/v1/auth/login",
            json={"username": Config.OPERATOR_USERNAME, "password": Config.OPERATOR_PASSWORD},
        ).get_json()["access_token"]
        blocked = c.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers={"Authorization": f"Bearer {op_tok}"},
            json={"desired_state": "ON"},
        )
        assert blocked.status_code == 403
        assert blocked.get_json()["error"] == "PHYSICAL_CONTROL_DISABLED"
    with app_bad.app_context():
        db.session.remove()
        db.engine.dispose()

    # 3. Explicitly authorized ("true") -> armed in /health and /live-snapshot while demo stays isolated
    monkeypatch.setenv("ALLOW_PHYSICAL_RELAY_CONTROL", "true")
    app_armed = create_app(config_class=IsolatedOptBConfig, initialize_seed=True)
    with app_armed.test_client() as c:
        h = c.get("/api/v1/health")
        assert h.status_code == 200
        assert h.get_json()["physical_relay_control_enabled"] is True

        # Demo snapshot shows flag, while Demo relay endpoint stays isolated (403)
        demo_snap = c.get("/api/v1/devices/retroguard-demo-001/live-snapshot?source=simulator")
        assert demo_snap.status_code == 200
        assert demo_snap.get_json()["physical_relay_control_enabled"] is True

        op_tok = c.post(
            "/api/v1/auth/login",
            json={"username": Config.OPERATOR_USERNAME, "password": Config.OPERATOR_PASSWORD},
        ).get_json()["access_token"]
        demo_block = c.post(
            "/api/v1/devices/retroguard-demo-001/relay",
            headers={"Authorization": f"Bearer {op_tok}"},
            json={"desired_state": "ON"},
        )
        assert demo_block.status_code == 403
        assert demo_block.get_json()["error"] == "SIMULATOR_HARDWARE_ISOLATION"

        # Seed 1 hardware frame and verify hardware snapshot + status endpoints match /health
        hw_tel = c.post(
            "/api/v1/telemetry",
            headers={"X-Device-Key": Config.DEVICE_INGEST_KEY},
            json={
                "device_id": "retroguard-hw-001",
                "sample_id": "optb-hw-seed-1",
                "source": "hardware",
                "timestamp": _iso(datetime.now(timezone.utc)),
                "voltage": 6.0,
                "current": 0.0,
                "temperature": 26.8,
                "vibration": 0.003,
                "relay_status": "UNKNOWN",
            },
        )
        assert hw_tel.status_code == 201
        hw_snap = c.get("/api/v1/devices/retroguard-hw-001/live-snapshot?source=hardware")
        assert hw_snap.status_code == 200
        assert hw_snap.get_json()["physical_relay_control_enabled"] is True
        hw_status = c.get("/api/v1/devices/retroguard-hw-001/status")
        assert hw_status.status_code == 200
        assert hw_status.get_json()["physical_relay_control_enabled"] is True
    with app_armed.app_context():
        db.session.remove()
        db.engine.dispose()


def test_operator_env_credentials_sync_and_reset_cli(monkeypatch, tmp_path):
    """Verify updated OPERATOR_USERNAME/OPERATOR_PASSWORD override stale DB hashes and reset-operator works."""
    from app import create_app
    from app.config import Config
    from app.extensions import db

    db_uri = f"sqlite:///{(tmp_path / 'op_sync.db').as_posix()}"

    class ProdAuthSyncConfig(Config):
        TESTING = False
        RATELIMIT_ENABLED = False
        AI_AUTO_TRAIN = False
        SQLALCHEMY_DATABASE_URI = db_uri

    # 1. Seed initial database with legacy/initial production credentials
    monkeypatch.setenv("FLASK_ENV", "production")
    monkeypatch.setenv("SECRET_KEY", "test-prod-secret-key-alpha-123456")
    monkeypatch.setenv("DEVICE_INGEST_KEY", "test-prod-device-key-alpha-123456")
    monkeypatch.setenv("ADMIN_API_KEY", "test-prod-admin-key-alpha-123456")
    monkeypatch.setenv("OPERATOR_USERNAME", "operator")
    monkeypatch.setenv("OPERATOR_PASSWORD", "OldRotatedPass!2026")
    monkeypatch.delenv("ALLOW_PHYSICAL_RELAY_CONTROL", raising=False)

    app_initial = create_app(config_class=ProdAuthSyncConfig, initialize_seed=True)
    with app_initial.test_client() as c:
        ok_old = c.post("/api/v1/auth/login", json={"username": "operator", "password": "OldRotatedPass!2026"})
        assert ok_old.status_code == 200
    with app_initial.app_context():
        db.session.remove()
        db.engine.dispose()

    # 2. Rotate OPERATOR_PASSWORD & OPERATOR_USERNAME in env and restart against existing DB
    monkeypatch.setenv("OPERATOR_USERNAME", "nie_operator ")
    monkeypatch.setenv("OPERATOR_PASSWORD", "NewProdStrongPass#987")
    app_rotated = create_app(config_class=ProdAuthSyncConfig, initialize_seed=True)
    with app_rotated.test_client() as c:
        # Stale old password must be rejected
        stale = c.post("/api/v1/auth/login", json={"username": "nie_operator", "password": "OldRotatedPass!2026"})
        assert stale.status_code == 401
        assert stale.get_json()["error"] == "INVALID_CREDENTIALS"

        # Invalid username/password rejected cleanly
        bad_user = c.post("/api/v1/auth/login", json={"username": "wrong-user", "password": "NewProdStrongPass#987"})
        assert bad_user.status_code == 401
        missing = c.post("/api/v1/auth/login", json={"username": "nie_operator", "password": ""})
        assert missing.status_code == 400

        # Valid new env credentials (even with surrounding spaces on username) succeed
        ok_new = c.post("/api/v1/auth/login", json={"username": " nie_operator ", "password": "NewProdStrongPass#987"})
        assert ok_new.status_code == 200
        tok = ok_new.get_json()["access_token"]
        assert ok_new.get_json()["user"]["username"] == "nie_operator"

        # Protected settings endpoint works with token while physical relay lock stays enforced (403)
        upd = c.put(
            "/api/v1/settings",
            headers={"Authorization": f"Bearer {tok}"},
            json={"device_id": "retroguard-demo-001", "tariff_inr_per_kwh": 8.25},
        )
        assert upd.status_code == 200
        locked = c.post(
            "/api/v1/devices/retroguard-hw-001/relay",
            headers={"Authorization": f"Bearer {tok}"},
            json={"desired_state": "ON"},
        )
        assert locked.status_code == 403
        assert locked.get_json()["error"] == "PHYSICAL_CONTROL_DISABLED"

        # Safe boolean diagnostics (never exposes secrets/hashes)
        h_synced = c.get("/api/v1/health")
        assert h_synced.status_code == 200
        assert h_synced.get_json()["operator_auth_synced"] is True

        diag_unauth = c.get("/api/v1/auth/diagnostics")
        assert diag_unauth.status_code == 401
        diag_auth = c.get("/api/v1/auth/diagnostics", headers={"Authorization": f"Bearer {tok}"})
        assert diag_auth.status_code == 200
        diag_json = diag_auth.get_json()
        assert set(diag_json.keys()) == {
            "operator_exists",
            "operator_is_active",
            "env_username_configured",
            "env_password_configured",
            "password_hash_matches_env",
        }
        assert all(isinstance(v, bool) and v is True for v in diag_json.values())

        # CLI `reset-operator --from-env`, `verify-operator`, and explicit `--password` all succeed
        runner = app_rotated.test_cli_runner()
        cli_verify = runner.invoke(args=["verify-operator"])
        assert cli_verify.exit_code == 0
        assert '"password_hash_matches_env": true' in cli_verify.output

        cli_env = runner.invoke(args=["reset-operator", "--from-env"])
        assert cli_env.exit_code == 0
        assert "nie_operator" in cli_env.output

        cli_pw = runner.invoke(args=["reset-operator", "--username", "cli_op", "--password", "CliResetPass!456"])
        assert cli_pw.exit_code == 0
        ok_cli = c.post("/api/v1/auth/login", json={"username": "cli_op", "password": "CliResetPass!456"})
        assert ok_cli.status_code == 200
    with app_rotated.app_context():
        db.session.remove()
        db.engine.dispose()

    # 3. Cross-process production `run:app` reproduction: outdated hash in DB is synced at startup & committed to disk
    import os
    from pathlib import Path
    import subprocess
    import sys

    backend_dir = str(Path(__file__).resolve().parent.parent)
    sub_db = tmp_path / "cross_proc_prod.db"
    sub_env = os.environ.copy()
    sub_env.update(
        {
            "FLASK_ENV": "production",
            "DATABASE_URL": f"sqlite:///{sub_db.as_posix()}",
            "SECRET_KEY": "test-prod-secret-key-beta-123456",
            "DEVICE_INGEST_KEY": "test-prod-device-key-beta-123456",
            "ADMIN_API_KEY": "test-prod-admin-key-beta-123456",
            "OPERATOR_USERNAME": "operator",
            "OPERATOR_PASSWORD": "InitialStalePassword!1",
            "AI_AUTO_TRAIN": "false",
        }
    )
    seed_proc = subprocess.run(
        [sys.executable, "-c", "import run; c=run.app.test_client(); assert c.post('/api/v1/auth/login', json={'username':'operator','password':'InitialStalePassword!1'}).status_code==200"],
        cwd=backend_dir,
        env=sub_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert seed_proc.returncode == 0, seed_proc.stderr

    sub_env["OPERATOR_PASSWORD"] = "RotatedFreshPassword!2"
    sync_proc = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import run; c=run.app.test_client(); "
                "assert c.get('/api/v1/health').get_json()['operator_auth_synced'] is True; "
                "assert c.post('/api/v1/auth/login', json={'username':'operator','password':'InitialStalePassword!1'}).status_code==401; "
                "assert c.post('/api/v1/auth/login', json={'username':'operator','password':'RotatedFreshPassword!2'}).status_code==200"
            ),
        ],
        cwd=backend_dir,
        env=sub_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert sync_proc.returncode == 0, sync_proc.stderr

    # 4. Local dev restart without env vars preserves manual CLI reset password (does not overwrite with default demo pass)
    monkeypatch.setenv("FLASK_ENV", "development")
    monkeypatch.delenv("OPERATOR_USERNAME", raising=False)
    monkeypatch.delenv("OPERATOR_PASSWORD", raising=False)
    app_dev = create_app(config_class=ProdAuthSyncConfig, initialize_seed=True)
    with app_dev.test_client() as c:
        ok_cli_preserved = c.post("/api/v1/auth/login", json={"username": "cli_op", "password": "CliResetPass!456"})
        assert ok_cli_preserved.status_code == 200
        default_blocked = c.post("/api/v1/auth/login", json={"username": "operator", "password": "retroguard-demo-pass"})
        assert default_blocked.status_code == 401
    with app_dev.app_context():
        db.session.remove()
        db.engine.dispose()








