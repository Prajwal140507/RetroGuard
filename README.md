# RETROGUARD

**Retrofit Module for Appliance Health and Energy Monitoring**  
**Tagline:** *Monitor. Protect. Save.*  
**Institution:** The National Institute of Engineering (NIE), Mysuru

---

## 1. Project Objective

**RetroGuard** is a full-stack IoT platform that monitors electrical appliances (such as refrigerators, washing machines, fans, and our low-voltage DC motor college demonstration unit) to improve operational visibility, maintenance awareness, and energy efficiency.

It tracks:
- **Electrical & Mechanical Sensors:** Voltage (`V`), Current (`A`), Housing Temperature (`°C`), and Dynamic RMS Vibration (`g`, excluding static `1 g` gravity)
- **Energy & Cost:** Instantaneous Power (`W`), Timestamp-Integrated Energy (`Wh` / `kWh`), and Electricity Cost in Indian Rupees (`₹`)
- **Diagnostics:** Explainable `0–100` Appliance Health Score, Maintenance Advisories, Experimental `scikit-learn` Isolation Forest AI Insights, Deduplicated Alerts, and Downloadable PDF/CSV Reports

> **Scope & Safety Disclaimer:** RetroGuard is a supervised demonstration prototype. It does not claim to detect every electrical/mechanical fault or predict exact remaining appliance lifespan. Physical relay control remains disabled (`ALLOW_PHYSICAL_RELAY_CONTROL = False`), and cloud software never substitutes for local electrical protection.

---

## 2. System Architecture

```mermaid
flowchart LR
    Sim["Virtual Arduino Simulator<br/>(or Future UNO R4 WiFi / Minima+Gateway)"] -->|"POST /api/v1/telemetry<br/>X-Device-Key + UTC JSON"| API["Flask REST API + Gunicorn<br/>(/api/v1/*)"]
    API --> Val["Schema Validation &<br/>Sample Deduplication"]
    Val --> DB[("SQLAlchemy ORM<br/>SQLite (Local) / PostgreSQL (Cloud)")]
    Val --> Eng["Power, Timestamp Energy<br/>& INR Cost Engine"]
    Val --> Health["Explainable Health &<br/>Advisory Engine"]
    Val --> AI["Experimental Isolation Forest<br/>(Trained on Simulated Data)"]
    Eng --> Alerts["Deduplicated Smart Alerts<br/>& Recovery Tracking"]
    Health --> Alerts
    AI --> Alerts
    API -->|"HTTPS JSON + PDF/CSV"| UI["React + TypeScript + Vite PWA<br/>(Light Theme + Motion + Recharts)"]
```

---

## 3. Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend PWA** | React, TypeScript, Vite, Tailwind CSS, Motion (`motion`), Lucide Icons, Recharts, Service Worker |
| **Backend API** | Python 3.14, Flask 3.1, SQLAlchemy 2.1, Flask-Migrate (Alembic), Flask-CORS, Flask-Limiter, Gunicorn, ReportLab |
| **AI / Analytics** | `scikit-learn` (`IsolationForest` + `StandardScaler`), `numpy`, `scipy`, `joblib` |
| **Database** | SQLite (local development) & PostgreSQL (`psycopg` v3 for Render cloud deployment) |
| **Simulator** | Python `requests` HTTP client with 13 scenarios, state sync, and bounded retry/recovery |

---

## 4. Key Application Screens & Features

1. **Splash Screen:** Animated RetroGuard shield/bolt logo, electrical pulse SVG, and backend connectivity status.
2. **Home Dashboard:** Animated DC motor illustration reflecting operating status, circular Health Score gauge, AI behaviour badge, live sparkline sensor cards, instantaneous power, energy, and INR cost.
3. **Live Monitoring:** Individual Voltage, Current, Temperature, Vibration, and Power graphs (`Recent`, `Hourly`, `Daily`), min/max/avg stats, and explicit stale/offline/invalid-reading indicators.
4. **Appliance Health & AI Insights:** Explainable `0–100` score breakdown, voltage stability, operating duty, maintenance advisories, Health Score Trend chart, and experimental Isolation Forest anomaly detection with $z$-score sensor deviation context.
5. **Energy & Cost (`₹`):** Today, Yesterday, 7-Day, 30-Day, Total, and custom date-range energy totals with gap-protected timestamp integration and configurable `₹/kWh` tariff.
6. **Alerts & Notifications:** Deduplicated alerts across 8+ categories, frequency bar chart, recovery timestamps, operator acknowledgement, and optional tab-open browser notifications.
7. **Appliance Control:** Simulator-only ON/OFF switch, command audit log, and locked physical relay safety guard (`403 PHYSICAL_CONTROL_DISABLED`).
8. **History & Reports:** Paginated sensor/AI/alert/status tables, printable view, downloadable **CSV**, and formatted multi-section **PDF reports** with embedded charts and page numbers.
9. **Virtual Arduino Lab:** Interactive controls for all 13 scenarios, manual sensor sliders, interval adjustment, live API log, and **Guided Demonstration Mode**.
10. **Fullscreen Presentation Mode:** Classroom-ready live dashboard with Start/Pause/Stop/Reset guided walkthrough.
11. **Settings & About RetroGuard:** Configurable demonstration thresholds, timezone, reduced-motion toggle, interactive architecture diagram, and NIE Mysuru project overview.

*(Demo screenshots captured during verification use strictly non-sensitive simulated data from `retroguard-demo-001`.)*

---

## 5. Folder Structure

```text
RetroGuard/
├── .github/workflows/ci.yml   # GitHub Actions CI (pytest + TypeScript + Vite build)
├── backend/                   # Flask API, SQLAlchemy models, Alembic migrations, AI, PDF & tests
├── simulator/                 # Virtual Arduino Simulator (13 scenarios + HTTP client + tests)
├── frontend/                  # React + TypeScript + Vite + Tailwind + Motion PWA
├── firmware/                  # Future Arduino UNO R4 WiFi / Minima integration guide
├── deployment/                # Render deployment, backup/recovery, and security audit docs
├── docs/                      # Architecture, REST API spec, Frontend contract, Progress checklist
├── .env.example               # Placeholder environment configuration template
├── .gitignore                 # Excludes secrets, venv, node_modules, local DBs, and build artifacts
├── render.yaml                # Render Blueprint (Backend, Static PWA, PostgreSQL)
└── start_retroguard.ps1       # One-command Windows PowerShell local launcher
```

---

## 6. Installation & Local Startup

### Prerequisites
- Python 3.14+ (`venv` & `pip`)
- Node.js LTS (`v26+` / `npm`)

### Initial Setup (First Time Only)
```powershell
# 1. Copy environment template
Copy-Item .env.example .env

# 2. Backend virtual environment & dependencies
cd backend
python -m venv venv
.\venv\Scripts\pip.exe install -r requirements.txt
.\venv\Scripts\flask.exe --app run.py db upgrade

# 3. Frontend dependencies
cd ..\frontend
& "C:\Program Files\nodejs\npm.cmd" install
```

### Option A — One-Command Launcher (Windows PowerShell)
```powershell
.\start_retroguard.ps1
```
Opens Backend (`http://127.0.0.1:5000`), Virtual Arduino Simulator, and Frontend (`http://localhost:5173/`). Press `Ctrl+C` inside each terminal window to stop.

### Option B — Manual Startup (Three PowerShell Terminals)
```powershell
# Terminal 1 — Backend API
cd backend ; .\venv\Scripts\python.exe run.py

# Terminal 2 — Virtual Arduino Simulator
.\backend\venv\Scripts\python.exe -m simulator.virtual_arduino

# Terminal 3 — Frontend Dev Server
cd frontend ; & "C:\Program Files\nodejs\npm.cmd" run dev
```

### Resetting Local Operator Credentials
```powershell
cd backend
.\venv\Scripts\flask.exe --app run.py reset-operator --username operator
```

---

## 7. Documentation Index

- **REST API Reference:** [docs/API.md](docs/API.md)
- **System Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Virtual Arduino Simulator:** [simulator/README.md](simulator/README.md)
- **Cloud Deployment (Render & PostgreSQL):** [deployment/CLOUD_DEPLOYMENT.md](deployment/CLOUD_DEPLOYMENT.md)
- **Backup, Migration & Recovery:** [deployment/BACKUP_AND_RECOVERY.md](deployment/BACKUP_AND_RECOVERY.md)
- **Pre-Deployment Security Audit:** [deployment/SECURITY_AUDIT.md](deployment/SECURITY_AUDIT.md)
- **Future Arduino Firmware Integration:** [firmware/README.md](firmware/README.md)
- **Development Progress Checklist:** [docs/PROGRESS.md](docs/PROGRESS.md)

---

## 8. Known Limitations & Roadmap

- **Physical Hardware Pending:** Physical Arduino UNO R4 hardware and sensors are under independent development; only virtual simulator data is verified so far.
- **AI Model Scope:** Isolation Forest (`1.0.0-sim-iforest`) is trained and evaluated strictly on simulated DC motor data; simulated metrics do not represent real-world fault accuracy.
- **PWA Notifications:** Optional browser notifications operate only after user permission and only while the browser tab remains open.
- **Roadmap:** Phases 1–7 complete (local stack, AI, PDF/CSV reports, PWA, Presentation Mode, CI, and Render/Git preparation). Phases 8–9 cover approved cloud deployment on Render and physical Arduino hardware integration.
