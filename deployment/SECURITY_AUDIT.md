# RetroGuard — Pre-Deployment Security Audit Checklist

| Control | Implementation & Verification | Status |
| --- | --- | --- |
| **Operator Authentication** | `POST /api/v1/auth/login` verifies salted Werkzeug password hashes in `authorized_users` and issues signed time-limited `itsdangerous` Bearer tokens. | Verified |
| **Private Telemetry Read Protection** | `REQUIRE_READ_AUTH` defaults to `true` when `FLASK_ENV=production` (`@require_read_auth` on devices, latest, history, health, AI insights, energy, alerts, settings, and PDF/CSV exports). | Verified |
| **Device Ingestion Auth** | `POST /api/v1/telemetry` requires `X-Device-Key` validated with constant-time `hmac.compare_digest`. `/api/v1/simulator/state` accepts `X-Device-Key` or operator credentials. | Verified |
| **Production Default-Secret Guard** | `Config.validate_production_safety()` blocks startup if `FLASK_ENV=production` uses any default dev secret/password (`SECRET_KEY`, `DEVICE_INGEST_KEY`, `ADMIN_API_KEY`, `OPERATOR_PASSWORD`). | Verified |
| **Physical Relay Safety Lock** | `ALLOW_PHYSICAL_RELAY_CONTROL = False`; `POST /api/v1/devices/{id}/relay` and `target="hardware"` return `403 PHYSICAL_CONTROL_DISABLED`. | Verified |
| **CORS & Rate Limiting** | `Flask-CORS` restricts `/api/*` to configured `CORS_ORIGINS`; `Flask-Limiter` limits login (`20/min`), telemetry (`120/min`), and general routes (`300/min`). | Verified |
| **SQL Injection & Validation** | SQLAlchemy ORM parameterized queries everywhere + strict schema validation (`telemetry_schema.py`) rejecting non-numeric types, invalid ISO timestamps, and out-of-range frames. | Verified |
| **Frontend Secret Hygiene** | Automated bundle scan confirms `0` occurrences of server keys/passwords inside `frontend/dist/assets/*.js`. | Verified |
| **PWA Cache Isolation** | Service worker (`sw.js`) bypasses all `/api/*` and non-GET requests so telemetry and auth responses are never cached in the service worker. | Verified |
| **Demo vs Hardware Separation** | All records store `source` (`simulator` vs `hardware`) and `is_demo` boolean; endpoints and reports filter and label them explicitly. | Verified |
