"""Automated tests for telemetry ingestion, validation, power, energy, INR cost, and history."""

from datetime import datetime, timedelta, timezone


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def test_health_endpoint(client):
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["status"] == "ok"
    assert data["database"] == "connected"
    assert data["physical_relay_control_enabled"] is False


def test_power_energy_cost_and_gap_protection(client, device_headers):
    base = datetime.now(timezone.utc) - timedelta(seconds=10)

    # Sample 1: 5.0 V * 0.4 A = 2.0 W (first sample -> 0 Wh)
    r1 = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "s-001",
            "source": "simulator",
            "timestamp": _iso(base),
            "voltage": 5.0,
            "current": 0.4,
            "temperature": 28.0,
            "vibration": 0.05,
            "relay_status": "ON",
        },
    )
    assert r1.status_code == 201
    assert r1.get_json()["reading"]["power_w"] == 2.0
    assert r1.get_json()["energy_increment"]["integration_status"] == "first_sample"

    # Sample 2 at +36s: 5.0 V * 0.4 A = 2.0 W -> 2.0 W * (36/3600) h = 0.02 Wh = 0.00002 kWh
    # Default tariff = 7.50 INR/kWh -> cost = 0.00015 INR
    r2 = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "s-002",
            "source": "simulator",
            "timestamp": _iso(base + timedelta(seconds=36)),
            "voltage": 5.0,
            "current": 0.4,
            "temperature": 28.2,
            "vibration": 0.06,
            "relay_status": "ON",
        },
    )
    assert r2.status_code == 201
    inc2 = r2.get_json()["energy_increment"]
    assert inc2["integration_status"] == "integrated"
    assert abs(inc2["energy_wh"] - 0.02) < 1e-6
    assert abs(inc2["energy_kwh"] - 0.00002) < 1e-8
    assert abs(inc2["cost_inr"] - 0.00015) < 1e-7

    # Sample 3 after unexplained 120s gap -> must NOT integrate energy across gap
    r3 = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "s-003",
            "source": "simulator",
            "timestamp": _iso(base + timedelta(seconds=156)),
            "voltage": 5.0,
            "current": 0.4,
            "temperature": 28.4,
            "vibration": 0.05,
            "relay_status": "ON",
        },
    )
    assert r3.status_code == 201
    inc3 = r3.get_json()["energy_increment"]
    assert inc3["integration_status"] == "skipped_gap"
    assert inc3["energy_wh"] == 0.0

    energy_resp = client.get("/api/v1/devices/retroguard-demo-001/energy?source=simulator")
    assert energy_resp.status_code == 200
    energy = energy_resp.get_json()
    assert abs(energy["total"]["energy_wh"] - 0.02) < 1e-4
    assert energy["skipped_gap_intervals"] == 1


def test_duplicate_sample_ignored(client, device_headers):
    ts = _iso(datetime.now(timezone.utc))
    payload = {
        "device_id": "retroguard-demo-001",
        "sample_id": "dup-001",
        "source": "simulator",
        "timestamp": ts,
        "voltage": 5.0,
        "current": 0.3,
        "temperature": 30.0,
        "vibration": 0.07,
        "relay_status": "ON",
    }
    first = client.post("/api/v1/telemetry", headers=device_headers, json=payload)
    assert first.status_code == 201

    second = client.post("/api/v1/telemetry", headers=device_headers, json=payload)
    assert second.status_code == 409
    assert second.get_json()["duplicate"] is True


def test_invalid_and_missing_sensor_data_handling(client, device_headers):
    now = datetime.now(timezone.utc)

    # 1. Structural schema error -> 400
    bad_schema = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={"device_id": "retroguard-demo-001", "sample_id": "bad-1", "timestamp": "not-a-date"},
    )
    assert bad_schema.status_code == 400
    assert bad_schema.get_json()["error"] == "VALIDATION_ERROR"

    # 2. Missing sensor channel (temperature: null) -> 201 partial + sensor_failure alert
    partial = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "partial-1",
            "source": "simulator",
            "timestamp": _iso(now - timedelta(seconds=4)),
            "voltage": 5.0,
            "current": 0.25,
            "temperature": None,
            "vibration": 0.08,
            "relay_status": "ON",
        },
    )
    assert partial.status_code == 201
    assert partial.get_json()["reading"]["data_quality"] == "partial"
    assert any(a["alert_type"] == "sensor_failure" for a in partial.get_json()["alerts_triggered"])

    # 3. Out-of-range invalid reading (voltage: -9.5) -> 422 + power_w=None
    invalid = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "invalid-1",
            "source": "simulator",
            "timestamp": _iso(now - timedelta(seconds=2)),
            "voltage": -9.5,
            "current": 0.25,
            "temperature": 29.0,
            "vibration": 0.08,
            "relay_status": "ON",
        },
    )
    assert invalid.status_code == 422
    assert invalid.get_json()["error"] == "INVALID_SENSOR_READING"
    assert invalid.get_json()["reading"]["power_w"] is None


def test_history_source_separation_and_csv_export(client, device_headers):
    now = datetime.now(timezone.utc)
    # Simulator sample
    client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-demo-001",
            "sample_id": "sim-1",
            "source": "simulator",
            "timestamp": _iso(now - timedelta(seconds=4)),
            "voltage": 5.0,
            "current": 0.25,
            "temperature": 29.0,
            "vibration": 0.06,
            "relay_status": "ON",
        },
    )
    # Hardware sample on another device
    client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-1",
            "source": "hardware",
            "timestamp": _iso(now - timedelta(seconds=2)),
            "voltage": 5.1,
            "current": 0.30,
            "temperature": 31.0,
            "vibration": 0.09,
            "relay_status": "ON",
        },
    )

    sim_hist = client.get("/api/v1/devices/retroguard-demo-001/history?source=simulator")
    assert sim_hist.status_code == 200
    assert sim_hist.get_json()["count"] == 1
    assert sim_hist.get_json()["readings"][0]["is_demo"] is True

    hw_hist = client.get("/api/v1/devices/retroguard-hw-001/history?source=hardware")
    assert hw_hist.status_code == 200
    assert hw_hist.get_json()["count"] == 1
    assert hw_hist.get_json()["readings"][0]["is_demo"] is False

    csv_resp = client.get("/api/v1/devices/retroguard-demo-001/export?source=simulator")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.content_type
    assert "voltage_V,current_A,temperature_C,vibration_g_rms,power_W" in csv_resp.get_data(as_text=True)


def test_automatic_relay_demo_telemetry_fields_and_isolation(app, client, device_headers):
    """Verify optional relay_demo_status and relay_demo_remaining_seconds validation, storage, and isolation."""
    now = datetime.now(timezone.utc)
    assert app.config["ALLOW_PHYSICAL_RELAY_CONTROL"] is False

    # 1. Valid frame with ON + 28s remaining
    res_on = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-demo-on-1",
            "source": "hardware",
            "timestamp": _iso(now - timedelta(seconds=2)),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": 27.0,
            "vibration": 0.003,
            "relay_status": "UNKNOWN",
            "relay_demo_status": "on",
            "relay_demo_remaining_seconds": 28,
        },
    )
    assert res_on.status_code == 201
    r_on = res_on.get_json()["reading"]
    assert r_on["relay_demo_status"] == "ON"
    assert r_on["relay_demo_remaining_seconds"] == 28
    # Actual relay feedback & operating status must remain isolated from simulated demo state
    assert r_on["relay_status"] == "UNKNOWN"
    assert r_on["operating_status"] == "IDLE"

    # 2. Valid frame with OFF + 0s boundary
    res_off = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-demo-off-1",
            "source": "hardware",
            "timestamp": _iso(now),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": 27.1,
            "vibration": 0.002,
            "relay_status": "UNKNOWN",
            "relay_demo_status": "OFF",
            "relay_demo_remaining_seconds": 0,
        },
    )
    assert res_off.status_code == 201
    r_off = res_off.get_json()["reading"]
    assert r_off["relay_demo_status"] == "OFF"
    assert r_off["relay_demo_remaining_seconds"] == 0
    assert r_off["relay_status"] == "UNKNOWN"

    # Verify persistence across /latest, /live-snapshot, and /history
    latest = client.get("/api/v1/devices/retroguard-hw-001/latest?source=hardware").get_json()
    assert latest["reading"]["relay_demo_status"] == "OFF"
    assert latest["reading"]["relay_demo_remaining_seconds"] == 0
    assert latest["device"]["last_relay_status"] == "UNKNOWN"

    snap = client.get("/api/v1/devices/retroguard-hw-001/live-snapshot?source=hardware").get_json()
    assert snap["latest"]["reading"]["relay_demo_status"] == "OFF"
    assert snap["physical_relay_control_enabled"] is False

    hist = client.get("/api/v1/devices/retroguard-hw-001/history?source=hardware&limit=5").get_json()
    assert len(hist["readings"]) == 2
    assert {r["relay_demo_status"] for r in hist["readings"]} == {"ON", "OFF"}

    # 3. Legacy/standard frame without relay_demo fields still works
    res_omitted = client.post(
        "/api/v1/telemetry",
        headers=device_headers,
        json={
            "device_id": "retroguard-hw-001",
            "sample_id": "hw-no-demo-1",
            "source": "hardware",
            "timestamp": _iso(now + timedelta(seconds=2)),
            "voltage": 6.0,
            "current": 0.0,
            "temperature": 27.1,
            "vibration": 0.003,
            "relay_status": "UNKNOWN",
        },
    )
    assert res_omitted.status_code == 201
    assert res_omitted.get_json()["reading"]["relay_demo_status"] is None
    assert res_omitted.get_json()["reading"]["relay_demo_remaining_seconds"] is None

    # 4. Invalid relay_demo values rejected cleanly (400 VALIDATION_ERROR)
    for bad_fields in (
        {"relay_demo_status": "UNKNOWN"},
        {"relay_demo_status": 1},
        {"relay_demo_remaining_seconds": -1},
        {"relay_demo_remaining_seconds": 31},
        {"relay_demo_remaining_seconds": True},
        {"relay_demo_remaining_seconds": 12.5},
        {"relay_demo_remaining_seconds": "20"},
    ):
        bad = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-hw-001",
                "sample_id": f"hw-bad-demo-{len(bad_fields)}-{hash(frozenset(bad_fields.items()))}",
                "source": "hardware",
                "timestamp": _iso(now + timedelta(seconds=4)),
                "voltage": 6.0,
                "current": 0.0,
                "temperature": 27.0,
                "vibration": 0.003,
                "relay_status": "UNKNOWN",
                **bad_fields,
            },
        )
        assert bad.status_code == 400
        assert bad.get_json()["error"] == "VALIDATION_ERROR"
