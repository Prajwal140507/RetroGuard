# RetroGuard REST API Documentation (`/api/v1`)

Base URL (local development): `http://127.0.0.1:5000/api/v1`

---

## Authentication & Security Headers

| Mechanism | Header | Used By |
| --- | --- | --- |
| Device Ingestion Key | `X-Device-Key: <DEVICE_INGEST_KEY>` | `POST /api/v1/telemetry` (and `GET /api/v1/simulator/state` when `REQUIRE_READ_AUTH=true`) |
| Operator Bearer Token | `Authorization: Bearer <access_token>` | Issued by `POST /api/v1/auth/login` for protected actions (and read endpoints when `REQUIRE_READ_AUTH=true` in production) |
| Admin API Key | `X-Admin-Key: <ADMIN_API_KEY>` | Alternative server/CLI auth for protected endpoints |

Unauthenticated requests to protected endpoints return `401 UNAUTHORIZED` or `401 UNAUTHORIZED_DEVICE`.

---

## Standard Error Format

```json
{
  "error": "ERROR_CODE",
  "message": "Human-readable explanation",
  "details": {}
}
```

Common status codes: `400` (`VALIDATION_ERROR`, `INVALID_JSON`), `401` (`UNAUTHORIZED`, `UNAUTHORIZED_DEVICE`, `INVALID_CREDENTIALS`), `403` (`PHYSICAL_CONTROL_DISABLED`), `404` (`NOT_FOUND`), `409` (duplicate `sample_id`), `422` (`INVALID_SENSOR_READING`), `429` (`RATE_LIMIT_EXCEEDED`), `500` (`INTERNAL_SERVER_ERROR`).

---

## Endpoints

### 1. System & Authentication

- **`GET /api/v1/health`** *(Public, exempt from rate limiting)*  
  Verifies API health, database connectivity, and confirms `physical_relay_control_enabled: false`.  
  Response `200`:
  ```json
  {
    "status": "ok",
    "service": "RetroGuard API",
    "version": "1.0.0",
    "database": "connected",
    "physical_relay_control_enabled": false,
    "timestamp_utc": "2026-12-12T09:08:27.352470+00:00"
  }
  ```

- **`POST /api/v1/auth/login`**  
  Request: `{"username": "operator", "password": "<OPERATOR_PASSWORD>"}`  
  Response `200`: `{"access_token": "...", "token_type": "Bearer", "expires_in_seconds": 43200, "user": {"username": "operator", "role": "operator"}}`

- **`GET /api/v1/auth/session`**  
  Response `200`: `{"authenticated": true|false, "operator": "<username>|null"}`

---

### 2. Telemetry Ingestion (Standard Arduino & Simulator Contract)

- **`POST /api/v1/telemetry`** *(Requires `X-Device-Key`)*  
  Request JSON:
  ```json
  {
    "device_id": "retroguard-demo-001",
    "sample_id": "demo-sample-001",
    "source": "simulator",
    "timestamp": "2026-12-12T08:00:00Z",
    "voltage": 5.0,
    "current": 0.25,
    "temperature": 29.5,
    "vibration": 0.08,
    "relay_status": "ON",
    "scenario": "normal"
  }
  ```
  Notes:
  - `vibration` represents **dynamic RMS vibration magnitude in `g`** (excluding static `1 g` gravitational acceleration).
  - Missing sensor fields (`null` or omitted) are stored as `data_quality: "partial"` and raise a `sensor_failure` alert (`201 Created`).
  - Out-of-range corrupted readings return `422 INVALID_SENSOR_READING`, record diagnostic quality info with `power_w: null`, skip energy integration, and raise a `sensor_failure` alert.
  - Duplicate `(device_id, sample_id)` returns `409` with `duplicate: true` and does not double-count energy.
  - Response `201`: includes `reading`, `energy_increment`, `health`, and `alerts_triggered`.

---

### 3. Devices, Monitoring, History, Health & Energy

- **`GET /api/v1/devices`** *(Optional `?source=simulator|hardware|all`)*  
  Lists registered devices with live `is_online` connectivity state.

- **`GET /api/v1/devices/{id}/status`**  
  Returns device metadata, `is_online`, `seconds_since_last_seen`, `offline_timeout_seconds`, `physical_relay_control_enabled`, and `status_history`.

- **`GET /api/v1/devices/{id}/latest`** *(Optional `?source=...`)*  
  Returns latest reading with `is_live` and `is_stale` flags so stale data is never shown as live.

- **`GET /api/v1/devices/{id}/history`**  
  Query params: `range=recent|hourly|daily|custom`, `start=<ISO-UTC>`, `end=<ISO-UTC>`, `source=simulator|hardware|all`, `include_invalid=true|false`, `limit=1..1000`, `offset=0..N`.  
  Returns paginated `readings`, `total_count`, `has_more`, and `stats` (`min`, `max`, `avg`, `count`) for `voltage`, `current`, `temperature`, `vibration`, and `power_w`.

- **`GET /api/v1/devices/{id}/health`** *(Optional `?source=...&window=20`)*  
  Returns explainable `health_score` (`0-100` or `null`), `health_status`, `health_label` (`Healthy`, `Attention required`, `Critical condition`, `Insufficient data`, `Device offline`), `score_factors`, `advisories`, `health_history`, `reasons[]`, `recommendations[]`, and `metrics` (voltage stability, operating pattern, trends, data quality).

- **`GET /api/v1/devices/{id}/ai-insights`** *(Optional `?source=...&limit=40`)*  
  Returns experimental `scikit-learn` Isolation Forest `model_metadata` (trained solely on simulated DC motor data), `latest_inference` (`is_anomaly`, `behavior_label`, `anomaly_score`, `contributing_deviations`), and `recent_history`.

- **`POST /api/v1/ai/retrain`** *(Requires operator auth)*  
  Retrains the experimental Isolation Forest model on reproducible simulated data and returns updated simulated evaluation metrics.

- **`GET /api/v1/devices/{id}/energy`** *(Optional `?source=...&start=...&end=...`)*  
  Returns `instantaneous_power_w`, `power_stats` (`min_power_w`, `max_power_w`, `avg_power_w`, `operating_duration_seconds`), `total`, `today`, `yesterday`, `weekly`, `monthly`, `custom_range`, `hourly_series`, `skipped_gap_intervals`, and clearly labelled `projection` (`estimated: true`).

- **`GET /api/v1/devices/{id}/export`** *(Optional `?source=...&range=...&start=...&end=...`)*  
  Downloads CSV report (`text/csv`) containing timestamps, units, device identity, and `DEMO`/`HARDWARE` data-source labels.

- **`GET /api/v1/devices/{id}/report.pdf`** *(Optional `?source=...&range=...&start=...&end=...`)*  
  Downloads a formatted multi-section PDF report (`application/pdf`) with NIE Mysuru branding, embedded vector chart, sensor summary, energy/INR cost, health factors, AI insights, alert history, and page numbers.

- **`POST /api/v1/devices/{id}/relay`** *(Requires operator auth)*  
  Documented future hardware endpoint. Currently returns **`403 PHYSICAL_CONTROL_DISABLED`** to enforce safety until hardware validation.

---

### 4. Alerts & Settings

- **`GET /api/v1/alerts`**  
  Query params: `device_id`, `status=active|resolved|all`, `severity=info|warning|critical`, `source=simulator|hardware`, `limit`.  
  Returns deduplicated alerts with `occurrence_count`, `first_triggered_at`, `last_triggered_at`, `acknowledged`, and `unacknowledged_active_count`.

- **`POST /api/v1/alerts/{id}/acknowledge`** *(Requires operator auth)*  
  Marks alert acknowledged with timestamp and operator name.

- **`GET /api/v1/settings`** *(Optional `?device_id=...`)*  
  Returns configurable demonstration thresholds, INR tariff, refresh interval, timezone, and app version (never exposes server secrets).

- **`PUT /api/v1/settings`** *(Requires operator auth)*  
  Updates `appliance_name`, `tariff_inr_per_kwh`, `thresholds`, `offline_timeout_seconds`, `data_refresh_interval_ms`, `notifications_enabled`, `reduced_motion`, `demo_mode`, and `timezone`.

---

### 5. Virtual Arduino Simulator Control (Simulator-Only)

- **`GET /api/v1/simulator/state`** *(Optional `?device_id=...`)* — Returns persisted simulator configuration and `supported_scenarios`.
- **`GET /api/v1/simulator/commands`** *(Optional `?device_id=...&limit=50`)* — Returns audit log of simulator commands.
- **`POST /api/v1/simulator/start`** *(Requires operator auth)* — Marks simulation active (`interval_seconds` optional).
- **`POST /api/v1/simulator/stop`** *(Requires operator auth)* — Stops simulation.
- **`POST /api/v1/simulator/scenario`** *(Requires operator auth)* — Sets `scenario` (`normal`, `overvoltage`, `undervoltage`, `overcurrent`, `overheating`, `abnormal_vibration`, `multiple_abnormalities`, `device_disconnection`, `device_reconnection`, `missing_sensor_data`, `invalid_sensor_readings`, `gradual_deterioration`, `appliance_off`).
- **`POST /api/v1/simulator/control`** *(Requires operator auth)* — Updates simulator `relay_status` (`ON`/`OFF`), `interval_seconds`, `simulate_offline`, or manual sensor `overrides`. Rejects `target: "hardware"` with `403`.
