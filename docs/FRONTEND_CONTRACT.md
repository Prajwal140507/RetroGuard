# RetroGuard Frontend Integration Contract (Preparation for Phase 4)

This document defines the exact backend endpoints, TypeScript-ready payload shapes, and UI integration rules for the upcoming React + TypeScript + Vite PWA frontend.

---

## 1. Configuration & Security Rules

- Frontend reads its API base URL from `VITE_API_BASE_URL` (default `http://127.0.0.1:5000`).
- **Never** embed `ADMIN_API_KEY`, `DEVICE_INGEST_KEY`, `SECRET_KEY`, or database URLs in `frontend/` or `VITE_*` variables.
- Protected operator actions (`PUT /settings`, `POST /alerts/{id}/acknowledge`, `POST /simulator/start|stop|scenario|control`) require an authenticated Bearer token from `POST /api/v1/auth/login`.
- Physical relay control (`POST /api/v1/devices/{id}/relay`) always returns `403 PHYSICAL_CONTROL_DISABLED`.

---

## 2. Primary Endpoints Used by Frontend Screens

| Screen | Endpoints |
| --- | --- |
| Splash & Connectivity Banner | `GET /api/v1/health`, `GET /api/v1/auth/session` |
| Home Dashboard | `GET /api/v1/devices/{id}/status`, `/latest`, `/health`, `/energy`, `GET /api/v1/alerts?status=active` |
| Live Monitoring | `GET /api/v1/devices/{id}/latest`, `GET /api/v1/devices/{id}/history?range=recent\|hourly\|daily` |
| Health & Intelligence | `GET /api/v1/devices/{id}/health` (`health_score`, `health_status`, `reasons`, `recommendations`, `metrics.trends`, `metrics.valid_ratio`) |
| Energy & Cost (₹) | `GET /api/v1/devices/{id}/energy` (`instantaneous_power_w`, `total`, `today`, `weekly`, `monthly`, `hourly_series`, `projection`, `skipped_gap_intervals`) |
| Alerts Centre | `GET /api/v1/alerts`, `POST /api/v1/alerts/{id}/acknowledge` |
| Appliance Control | `GET /api/v1/devices/{id}/status`, `GET /api/v1/simulator/state`, `GET /api/v1/simulator/commands`, `POST /api/v1/simulator/control` |
| History & Reports | `GET /api/v1/devices/{id}/history`, `GET /api/v1/alerts`, `GET /api/v1/devices/{id}/export` |
| Virtual Arduino Lab | `GET /api/v1/simulator/state`, `GET /api/v1/simulator/commands`, `POST /api/v1/simulator/start\|stop\|scenario\|control` |
| Settings | `GET /api/v1/settings`, `PUT /api/v1/settings`, `POST /api/v1/auth/login` |

---

## 3. Core Payload Shapes

### Latest Reading (`GET /api/v1/devices/{id}/latest`)
```json
{
  "has_data": true,
  "is_live": true,
  "is_stale": false,
  "age_seconds": 1.4,
  "device": {
    "id": "retroguard-demo-001",
    "name": "DC Motor Demo Unit",
    "is_online": true,
    "is_demo": true,
    "last_relay_status": "ON",
    "last_operating_status": "RUNNING",
    "last_health_score": 98.0,
    "last_health_status": "normal"
  },
  "reading": {
    "sample_id": "sim-retroguard-demo-001-...",
    "source": "simulator",
    "is_demo": true,
    "timestamp": "2026-12-12T09:16:57.837662+00:00",
    "voltage": 5.01,
    "current": 0.26,
    "temperature": 29.8,
    "vibration": 0.08,
    "power_w": 1.3026,
    "relay_status": "ON",
    "operating_status": "RUNNING",
    "data_quality": "valid"
  }
}
```

### Simulator State (`GET /api/v1/simulator/state`)
```json
{
  "simulator": {
    "device_id": "retroguard-demo-001",
    "is_running": false,
    "scenario": "normal",
    "relay_status": "ON",
    "interval_seconds": 2.0,
    "simulate_offline": false,
    "overrides": {},
    "target_mode": "simulator",
    "updated_at": "2026-12-12T09:16:57+00:00"
  },
  "supported_scenarios": [
    "abnormal_vibration", "appliance_off", "device_disconnection",
    "device_reconnection", "gradual_deterioration", "invalid_sensor_readings",
    "missing_sensor_data", "multiple_abnormalities", "normal",
    "overcurrent", "overheating", "overvoltage", "undervoltage"
  ]
}
```

### Frontend UI Rules
- Never display readings when `is_stale: true` or `is_online: false` as live; always surface stale/offline/cached badges clearly.
- Always display a `DEMO DATA` badge when `is_demo === true`.
- Honor bright light theme (`#F8FAFC`, `#FFFFFF`, `#10B981`, `#3B82F6`, `#8B5CF6`, `#F59E0B`, `#EF4444`) and `prefers-reduced-motion` / Settings `reduced_motion`.
