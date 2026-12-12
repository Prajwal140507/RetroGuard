"""Automated Phase 5 tests for Isolation Forest AI, fallback, advisories, energy, and PDF reports."""

from datetime import datetime, timedelta, timezone
import numpy as np

from app.analytics.ai_anomaly import (
    clear_model_cache,
    generate_training_and_evaluation_splits,
    predict_anomaly,
    train_and_save_model,
)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def test_ai_training_evaluation_separation_and_inference(tmp_path):
    # Verify training and evaluation splits have zero identical rows
    splits = generate_training_and_evaluation_splits()
    train_set = {tuple(np.round(r, 6)) for r in splits["X_train"]}
    eval_set = {tuple(np.round(r, 6)) for r in splits["X_eval"]}
    assert len(train_set.intersection(eval_set)) == 0

    model_file = tmp_path / "test_iforest.joblib"
    clear_model_cache()
    bundle = train_and_save_model(model_path=model_file)
    assert model_file.exists()
    assert bundle["evaluation_metrics"]["simulated_evaluation_only"] is True
    assert bundle["evaluation_metrics"]["precision"] > 0.85
    assert bundle["evaluation_metrics"]["recall"] > 0.70

    # Normal reading -> Normal Behaviour
    norm_res = predict_anomaly(
        voltage=5.0,
        current=0.26,
        temperature=30.0,
        vibration=0.075,
        model_path=model_file,
        allow_auto_train=False,
    )
    assert norm_res["available"] is True
    assert norm_res["is_anomaly"] is False
    assert norm_res["behavior_label"] == "Normal Behaviour"

    # Abnormal reading -> Unusual Behaviour with vibration deviation context
    abn_res = predict_anomaly(
        voltage=6.1,
        current=1.15,
        temperature=54.0,
        vibration=0.65,
        model_path=model_file,
        allow_auto_train=False,
    )
    assert abn_res["available"] is True
    assert abn_res["is_anomaly"] is True
    assert abn_res["behavior_label"] == "Unusual Behaviour"
    assert abn_res["anomaly_score"] > norm_res["anomaly_score"]
    assert len(abn_res["contributing_deviations"]) >= 1
    clear_model_cache()


def test_ai_model_unavailable_and_corrupt_fallback(tmp_path):
    missing_path = tmp_path / "does_not_exist.joblib"
    clear_model_cache()
    res_missing = predict_anomaly(
        voltage=5.0,
        current=0.26,
        temperature=30.0,
        vibration=0.08,
        model_path=missing_path,
        allow_auto_train=False,
    )
    assert res_missing["available"] is False
    assert res_missing["behavior_label"] == "Unavailable"

    corrupt_path = tmp_path / "corrupt.joblib"
    corrupt_path.write_text("not a valid pickle", encoding="utf-8")
    clear_model_cache()
    res_corrupt = predict_anomaly(
        voltage=5.0,
        current=0.26,
        temperature=30.0,
        vibration=0.08,
        model_path=corrupt_path,
        allow_auto_train=False,
    )
    assert res_corrupt["available"] is False
    assert "threshold" in res_corrupt["explanation"].lower()
    clear_model_cache()


def test_ai_insights_retrain_auth_and_pdf_report_export(client, device_headers, operator_headers):
    # Retrain requires operator authentication
    assert client.post("/api/v1/ai/retrain").status_code == 401
    retrain = client.post("/api/v1/ai/retrain", headers=operator_headers)
    assert retrain.status_code == 200
    assert retrain.get_json()["model_metadata"]["available"] is True

    now = datetime.now(timezone.utc)
    # Stream 4 normal readings, then 2 abnormal readings
    for i in range(4):
        r = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-demo-001",
                "sample_id": f"p5-norm-{i}",
                "source": "simulator",
                "timestamp": _iso(now - timedelta(seconds=14 - i * 2)),
                "voltage": 5.01,
                "current": 0.26,
                "temperature": 29.8,
                "vibration": 0.075,
                "relay_status": "ON",
            },
        )
        assert r.status_code == 201
        assert "ai_anomaly" in r.get_json()

    for j in range(2):
        r_abn = client.post(
            "/api/v1/telemetry",
            headers=device_headers,
            json={
                "device_id": "retroguard-demo-001",
                "sample_id": f"p5-abn-{j}",
                "source": "simulator",
                "timestamp": _iso(now - timedelta(seconds=4 - j * 2)),
                "voltage": 6.05,
                "current": 1.12,
                "temperature": 52.5,
                "vibration": 0.62,
                "relay_status": "ON",
            },
        )
        assert r_abn.status_code == 201
        assert r_abn.get_json()["ai_anomaly"]["is_anomaly"] is True

    # AI insights endpoint
    insights = client.get("/api/v1/devices/retroguard-demo-001/ai-insights").get_json()
    assert insights["recent_anomaly_count"] >= 2
    assert insights["latest_inference"]["is_anomaly"] is True

    # Upgraded health endpoint includes score_factors, advisories, and health_history
    health = client.get("/api/v1/devices/retroguard-demo-001/health?window=10").get_json()
    assert len(health["score_factors"]) >= 4
    assert len(health["advisories"]) >= 1
    assert len(health["health_history"]) >= 4

    # Alerts include ai_anomaly and frequency summary
    alerts_data = client.get("/api/v1/alerts?device_id=retroguard-demo-001").get_json()
    assert any(a["alert_type"] == "ai_anomaly" for a in alerts_data["alerts"])
    assert alerts_data["frequency"]["by_severity"]["critical"] >= 1

    # Energy custom range & power_stats
    start_q = _iso(now - timedelta(minutes=5))
    end_q = _iso(now + timedelta(minutes=1))
    energy = client.get(
        f"/api/v1/devices/retroguard-demo-001/energy?start={start_q}&end={end_q}"
    ).get_json()
    assert energy["custom_range"]["energy_wh"] > 0
    assert energy["power_stats"]["max_power_w"] > energy["power_stats"]["min_power_w"]
    assert energy["power_stats"]["operating_duration_seconds"] > 0

    # History pagination
    page1 = client.get("/api/v1/devices/retroguard-demo-001/history?limit=3&offset=0").get_json()
    assert page1["count"] == 3
    assert page1["total_count"] == 6
    assert page1["has_more"] is True

    # PDF report export returns valid PDF binary
    pdf_resp = client.get("/api/v1/devices/retroguard-demo-001/report.pdf?source=simulator")
    assert pdf_resp.status_code == 200
    assert "application/pdf" in pdf_resp.content_type
    assert pdf_resp.data.startswith(b"%PDF-")
    assert len(pdf_resp.data) > 1500
