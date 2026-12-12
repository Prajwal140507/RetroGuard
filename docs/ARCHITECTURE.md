# RetroGuard — System Architecture & Dependency Plan

## 1. Architectural Principles

1. **Hardware-Independent Core:** The backend, database, simulator, and frontend communicate strictly through a versioned REST JSON contract (`/api/v1/*`). No physical Arduino, COM port, or sensor hardware is required during software development.
2. **Standard Telemetry Contract:** Both the Python Virtual Arduino Simulator and future physical Arduino hardware use the same `/api/v1/telemetry` JSON schema (`device_id`, `sample_id`, `source`, `timestamp`, `voltage`, `current`, `temperature`, `vibration`, `relay_status`).
3. **Database Portability:** SQLAlchemy ORM + Alembic/Flask-Migrate powers local SQLite development and cloud PostgreSQL deployment without changing application queries.
4. **Honest Analytics & Safety Boundaries:**
   - Power is computed as $P = V \times I$ (W).
   - Energy is integrated across valid consecutive sample intervals ($\Delta t$ from UTC timestamps), never across unexplained data gaps or disconnected periods, and never equated with instantaneous power.
   - Health scores (0–100) are explainable and derived from configurable thresholds, persistence, trend slopes, and data quality.
   - Remote ON/OFF actions during software development apply strictly to the Virtual Arduino Simulator; physical relay actuation stays disabled until independent hardware validation.

---

## 2. Planned Technology Stack

### Frontend (`frontend/`)
- **Core:** React + TypeScript + Vite
- **Styling:** Tailwind CSS (light-first theme: `#F8FAFC` background, `#FFFFFF` cards, `#10B981` emerald, `#3B82F6` blue, `#8B5CF6` violet, `#F59E0B` amber, `#EF4444` red, `#0F172A` / `#64748B` typography)
- **Animations:** Motion (`framer-motion` / `motion`) with `prefers-reduced-motion` support
- **Icons & Charts:** `lucide-react` and `recharts`
- **PWA:** Web App Manifest + service worker caching with explicit cached/offline labels

*Exact npm package versions will be installed and verified in Phase 4 after Node.js is installed with user approval.*

### Backend (`backend/`)
- **Framework:** Flask (REST API, Blueprints, JSON validation)
- **ORM & Migrations:** SQLAlchemy + Flask-SQLAlchemy + Flask-Migrate (Alembic)
- **Database Drivers:** Built-in `sqlite3` for local dev; `psycopg` (v3) for PostgreSQL in cloud deployment
- **Security & Middleware:** `Flask-CORS` (restricted origins), `Flask-Limiter` (rate limiting), header-based device key (`X-Device-Key`) and protected operation key (`X-Admin-Key`), structured JSON/standard Python logging
- **Production WSGI Server:** Gunicorn (Linux/Render) with Waitress or Flask dev server locally on Windows
- **Testing:** `pytest`

*Exact pip package versions will be tested against Python 3.14.7 inside a dedicated virtual environment and pinned into `backend/requirements.txt` in Phase 2.*

### Simulator (`simulator/`)
- **Runtime:** Python 3.14.7 using `requests` (and standard library `math`, `random`, `time`, `uuid`, `logging`)
- **Operation:** Runs as a standalone process or controlled via authenticated backend simulator endpoints, sending HTTP `POST /api/v1/telemetry` payloads with retry/backoff and offline simulation.

### Future Hardware (`firmware/`)
- **Arduino UNO R4 WiFi:** Connects directly over HTTPS (`WiFiS3` / TLS) to `/api/v1/telemetry`.
- **Arduino UNO R4 Minima:** Lacks built-in Wi-Fi; requires a separate local communication gateway (e.g., USB serial bridge script or ESP32/Raspberry Pi gateway) forwarding telemetry over HTTPS to the backend.

---

## 3. Verified Local Toolchain (Phase 1 Inspection)

| Tool | Status | Notes |
| --- | --- | --- |
| Python | **Installed** (`3.14.7`) | `pip 26.3` and `venv` verified working |
| winget | **Installed** | Available for approved installs |
| Node.js / npm | **Not installed** | Required in Phase 4 for React + Vite frontend |
| Git | **Not installed** | Recommended before Phase 7 for GitHub workflow |
