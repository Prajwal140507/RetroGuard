# RetroGuard — Development Progress Checklist

Track every phase from workspace setup to cloud readiness and future hardware documentation.

---

## Phase 1 — Workspace Inspection, Structure & Architecture
- [x] Inspect workspace (`c:\Users\prajw\OneDrive\Desktop`)
- [x] Verify available development tools (Python 3.14.7, pip 26.3, venv, winget; Node.js & Git pending user-approved install)
- [x] Create `RetroGuard/` project folder structure
- [x] Establish architecture and dependency choices (`docs/ARCHITECTURE.md`)
- [x] Create root configuration templates (`.gitignore`, `.env.example`, `README.md`, `firmware/README.md`)

## Phase 2 — Local Flask Backend & Database
- [x] Create Python virtual environment and verify package compatibility on Python 3.14.7
- [x] Pin verified dependencies in `backend/requirements.txt`
- [x] Implement SQLAlchemy models (devices, readings, energy records, alerts, health records, status history, simulator commands, settings, authorized users)
- [x] Set up database migrations (`backend/migrations/`)
- [x] Implement telemetry ingestion, validation, deduplication, power/energy/cost calculation, and REST API endpoints (`/api/v1/...`)
- [x] Write and run automated backend tests (`pytest` — 9/9 passed) and document API (`docs/API.md`)

## Phase 3 — Virtual Arduino Simulator
- [x] Build `simulator/config.py` with standardized port `5000` and environment configuration
- [x] Build `simulator/scenarios.py` supporting all 13 scenarios with realistic fluctuations, thermal inertia, and dynamic RMS vibration
- [x] Build `simulator/virtual_arduino.py` with HTTP REST transport, `X-Device-Key`, duplicate-safe retries, bounded reconnection, and backend state sync
- [x] Write and pass simulator unit + live HTTP integration tests (`simulator/tests/test_scenarios_and_client.py` — 12/12 total suite passed)
- [x] Verify end-to-end `Virtual Arduino → Flask API → SQLite → Analytics → Alerts` pipeline and persistence across backend restart
- [x] Document simulator (`simulator/README.md`) and Phase 4 frontend contract (`docs/FRONTEND_CONTRACT.md`)

## Phase 4 — Animated Frontend Core (Complete UI & Live API Integration)
- [x] Verify Node.js LTS (`v26.15.0`) & npm (`11.21.3`) installation (with user approval)
- [x] Initialize React + TypeScript + Vite + Tailwind CSS + Motion + Lucide + Recharts PWA (`frontend/`)
- [x] Implement bright light theme (`#F8FAFC`, `#FFFFFF`, `#10B981`, `#3B82F6`, `#8B5CF6`, `#F59E0B`, `#EF4444`), reduced-motion support, and responsive navigation (mobile bottom bar + More drawer + desktop sidebar)
- [x] Build all 11 screens connected to the live Flask backend (`http://127.0.0.1:5000`): Splash, Home Dashboard, Live Monitoring, Health & Intelligence, Energy & Cost (₹), Alerts & Notifications, Appliance Control (simulator-only), History & Reports (CSV + Print/PDF), Virtual Arduino Lab (13 scenarios + sliders), Settings, and About RetroGuard
- [x] Verify TypeScript check & Vite production build (`npm.cmd run build` succeeded) and launch dev server on `http://localhost:5173/`

## Phase 5 — Intelligence, Energy, Alerts, Control, History & Lab (Completed)
- [x] Upgrade Health & Intelligence engine with voltage stability, operating patterns, `score_factors`, `health_history`, and structured `advisories`
- [x] Implement separate experimental `scikit-learn` Isolation Forest AI anomaly detection module (`ai_anomaly.py`) with reproducible simulated training/evaluation splits, `joblib` persistence, z-score deviation attribution, and failure fallback
- [x] Upgrade Energy Analytics with `yesterday`, `custom_range`, `min/max/avg` power stats, and operating duration
- [x] Upgrade Smart Alerts (`ai_anomaly` alerts, recovery resolution, `frequency` analytics, optional browser alerts while tab is open)
- [x] Implement downloadable formatted PDF reports (`report_service.py` via ReportLab) with embedded chart and page numbers + filtered CSV exports
- [x] Add Guided Demonstration Mode to Virtual Arduino Lab, pagination to History, and AI Insights UI
- [x] Run expanded automated tests (`15/15` pytest passed), production build (`1.16s`), live PDF/CSV verification, and desktop/mobile browser E2E verification

## Phase 6 — UI/UX Polish, Responsiveness & Production Verification (Completed)
- [x] Harden production credential safety (`Config.validate_production_safety()`) and add `flask --app run.py reset-operator` CLI
- [x] Add lazy-loaded screen splitting (`index.js` reduced from `140.17 kB` to `62.53 kB`), `AbortController` polling cancellation, and duplicate-request guard
- [x] Build fullscreen **Presentation Mode** with Start/Pause/Stop/Reset guided demo and polished **Operator Sign-In** (password visibility toggle, session expiry notice, CLI reset guidance)
- [x] Generate real PNG PWA icons (`192x192`, `512x512`), `offline.html` fallback, and `sw.js` update lifecycle
- [x] Add collapsible desktop sidebar (`272px` ↔ `80px`), `:focus-visible` keyboard ring, `sr-only` chart summaries, and Cyan/Champagne accents
- [x] Create `start_retroguard.ps1` one-command Windows launcher and verify all 16 `pytest` checks, production preview (`4173`), PDF/CSV reports, and 7 viewports (`360px–1920px`)

## Phase 7 — GitHub & Render Cloud Preparation (Completed — Ready for Phase 8 Approval)
- [x] Install official Git for Windows (`v2.56.1.2`) and initialize repository on `main` branch
- [x] Harden `.gitignore` and `.env.example`, add `backend/gunicorn.conf.py`, `REQUIRE_READ_AUTH` production protection, and PostgreSQL URL/pool config
- [x] Create `render.yaml` Blueprint (Backend, Static PWA, PostgreSQL) and `.github/workflows/ci.yml`
- [x] Write `deployment/CLOUD_DEPLOYMENT.md`, `deployment/BACKUP_AND_RECOVERY.md`, `deployment/SECURITY_AUDIT.md`, and update `firmware/README.md` & `README.md`
- [x] Verify `17/17` pytest checks, `1.89s` Vite production build, and `0` leaked secrets in bundle/staged files
- [x] Configure local Git identity (`Prajwal Reddy` / `reddy2007may@gmail.com`) and create clean initial local commit on `main`
- [ ] Request explicit user approval before publishing private `Prajwal140507/RetroGuard` to GitHub or deploying to Render

## Phase 8 — Cloud Deployment & Verification
- [x] **Phase 8A (GitHub Publishing):** Pushed `main` to private `https://github.com/Prajwal140507/RetroGuard`; verified both GitHub Actions CI jobs pass
- [x] **Phase 8B (Render Cloud Deployment — Free Tier):** Deployed `retroguard-backend` (`https://retroguard-backend.onrender.com`), `retroguard-frontend` (`https://retroguard-frontend.onrender.com`), and `retroguard-db` (PostgreSQL 18) with HTTPS, CORS, and `REQUIRE_READ_AUTH=true`
- [x] **Phase 8C (Virtual Arduino Cloud Integration):** Added `.env.cloud` isolation, `start_cloud_simulator.ps1 -ResetKey`, cold-start `wake_backend()`, key whitespace stripping (`7517bbc`), and verified live Render `/api/v1/health` (`200 OK`) and cloud `X-Device-Key` auth (`200 OK`)
- [x] **ON/OFF Responsiveness & Polling Optimization:** Added lightweight `GET /api/v1/devices/<id>/live-snapshot`, zero-commit `GET /simulator/state`, embedded `simulator` state in `POST /telemetry` `201` responses, `0.5 s` interruptible simulator command wakeup, 2-tier visibility-aware frontend polling, immediate `Starting...`/`Stopping...` pending states, and error rollback (`20/20` pytest; 20-transition benchmark: `19.2 ms` avg backend cmd / `568.5 ms` avg simulator ack / `587.7 ms` avg total sync, max `640.7 ms`; hosted `/telemetry` `621.0 ms`; user-confirmed resolved on `https://retroguard-frontend.onrender.com/`)

## Phase 9 — Arduino UNO R4 WiFi Integration
- [x] **Phase 9A (Firmware Preparation & Real Hardware Integration Planning):**
  - Confirmed target microcontroller: **Arduino UNO R4 WiFi** (`WiFiS3`, `WiFiSSLClient`, `RTC`, `NTPClient`, `ArduinoJson`, `ArduinoHttpClient`)
  - Created modular firmware skeleton under `firmware/retroguard_uno_r4_wifi/` with gitignored `arduino_secrets.h`, TLS Root CA verification (`Google Trust Services` compatible with ESP32-S3 `cacrt_all.pem`), UTC ISO-8601 time sync, dynamic `1 g`-removed RMS vibration helper, null missing-sensor reporting, and compile-time relay-control disable lock (`0`)
  - Documented component compatibility and pending hardware specifications in `firmware/HARDWARE_COMPATIBILITY_CHECKLIST.md` (no PIR sensors; physical relay control disabled)
  - Hardened backend & frontend strict isolation between **Demo Mode (`retroguard-demo-001`, `simulator`)** and **Hardware Mode (`retroguard-hw-001`, `hardware`)**, including `403 SIMULATOR_HARDWARE_ISOLATION` guard and real-data AI disclaimer
- [x] **Phase 9B (Connectivity-Only Physical Test — PASSED on Arduino UNO R4 WiFi):**
  - Created and compiled standalone `firmware/connectivity_test/connectivity_test.ino` (`arduino:renesas_uno:unor4wifi`: `63480` B flash `24%`, `7584` B RAM `23%`) with zero sensor/motor/relay activation and TLS Root CA verification intact
  - Physical hardware verification passed on `COM7` (`115200 baud`) over 2.4 GHz WPA3-Personal mobile hotspot: first HTTPS probe timed out during Render Free cold start (>45 s); second HTTPS probe succeeded with **`HTTP 200 OK` in `16939 ms`** (`status: ok`, `database: connected`, `physical_relay_control_enabled: false`)
  - Reviewed Render cold-start window (`>= 65 s` recommended for initial wake probe + 1 retry) and Cloudflare `Transfer-Encoding: chunked` body decoding for upcoming Phase 9C cloud telemetry transport
- [x] **Phase 9C (Physical Hardware-to-Cloud-to-Frontend Integration — VERIFIED):**
  - Audited `hardware_reference/INA219_OLED_Diagnostic.txt` and `hardware_reference/Integrated_Sensor_Test.txt`
  - Resolved Arduino IDE libraries (`OneWire@2.3.8`, `DallasTemperature@4.1.0`, alongside `Adafruit INA219@1.2.3`, `Adafruit GFX Library@2.0.1`, `Adafruit SSD1306@2.5.18`, `Adafruit BusIO@1.17.4`, `WiFiS3`, `WiFiSSLClient`)
  - Created and compiled `firmware/RETROGUARD_Integrated_Cloud/RETROGUARD_Integrated_Cloud.ino` for `arduino:renesas_uno:unor4wifi` fixing INA219 signed zero-offset ADC clamping, MPU6050 `0.000 g` detection, DS18B20 `-127`/`85 °C` filtering, and NTP/RTC UTC sync (`2026-12-13T19:45:15Z`), with relay `D5` disabled (`INPUT`)
  - Verified live physical UNO R4 WiFi `HTTP 201` telemetry to Render (`retroguard-hw-001`, `source="hardware"`, `LIVE HARDWARE`, `1.02 V`, `0.000 A`, `27.2 °C`, `0.004 g` RMS, `relay_status="UNKNOWN"`) while preserving Demo Mode isolation
- [x] **Phase 9D (Hardware-Specific Analytics, Cloud Deployment & Settings Fix — VERIFIED):**
  - Documented nominal `6 V` hardware operating profile vs `5 V` simulator profile and unpowered `1.02 V` bench checks in `firmware/HARDWARE_CALIBRATION_PLAN.md`
  - Updated backend health/operating/alert analytics so unpowered/unloaded hardware reports `Unpowered / Standby Baseline` (`health_score: null`) instead of `100/100 Healthy` or false faults, and simulator-trained AI stays informational only for hardware until real baselines are validated
  - Pushed Phase 9D commit `5e53e3e` and Settings auto-refresh isolation fix `7f024e2` (adding `Idle Current Cutoff (A)` and unsaved-edit protection during background polling); verified `21/21` pytest cases, frontend build, Render deploy, and hosted site operation
- [ ] **Phase 9E (Supervised 6 V Hardware Validation, Standalone Operation & Final Demo):**
  - [x] **Standalone Laptop-Independent Operation (PASSED — Reported Physical Hardware Test):** Disconnected UNO R4 WiFi (`retroguard-hw-001`) from laptop USB and powered via independent supply over mobile hotspot; Arduino streamed real sensor readings directly to Render Cloud and updated the hosted RetroGuard app with zero USB Serial, Arduino IDE, PowerShell, local backend, Virtual Arduino simulator, or Antigravity required (`D5` relay control remains disabled)
  - [x] **Standalone Automatic Network Recovery & Live Cloud Alert Auto-Resolution (PASSED — Reported Physical + Cloud Verification):** Toggled mobile hotspot OFF and ON without restarting the Arduino or connecting a laptop; dashboard displayed `Device Offline`, `API Offline`, and cached fallback dashboard, then dual-network Render check verified **`Device Offline` alert generated**, Cloud API stayed connected, Arduino auto-reconnected, fresh `6.00 V` `IDLE` (`26.8 °C`, `0.003 g` RMS, `UNKNOWN` relay, `Insufficient Data`) resumed, and **`Device Offline` alert automatically transitioned to `Recovered / Resolved`**
  - [ ] **Remaining Pending Validations (Do NOT mark passed until executed under supervision):**
    - Hardware operating baselines (Stage A unpowered multimeter check `~1.02 V`, Stage B multimeter comparison on `6.00 V` powered idle rail, Stage C supervised active DC motor ON run `V`, `A`, `W`, `°C`, dynamic RMS `g`)
    - Hardware AI calibration (`150–300` clean `source="hardware"` samples + empirical baseline / separate evaluation split; `1.0.0-sim-iforest` remains informational only until validated)
    - Standalone power-restoration check (`~30 s` independent supply unplug/replug)
    - Alert accuracy under active `6 V` motor load (`6 V` zero false alerts during running/inrush, partial/missing channel handling)
    - Mobile PWA installation check and final NIE Mysuru project demonstration (physical relay switching disabled until separate instructor-supervised safety review)
- [x] **Phase 9F (DC Motor Safety Review & Website-to-Relay Architecture Planning — Prepared):**
  - Documented safety review & integration architecture (`firmware/PHASE9F_MOTOR_AND_RELAY_SAFETY_REVIEW.md`, `firmware/PHASE9F_RELAY_INTEGRATION_ARCHITECTURE.md`) covering supervised Stage C motor run protocol, `D5` active-LOW pull-up & flyback protection, inrush handling, authenticated piggybacked commands, physical feedback, network fail-safe, and local cutoffs (physical switching kept disabled)
- [x] **Phase 9G (App-to-Arduino Non-Actuating Dry-Run Command Verification — PASSED):**
  - Added `HardwareRelayCommand` (`2a9c4e7f1b03`), authenticated dry-run API (`POST /relay/dry-run`, piggybacked `pending_command` in `POST /telemetry` with `sort_keys=False`, `POST /relay/ack`), `ControlPage.tsx` Requested/Acknowledged/Physically-Confirmed UI, and non-actuating UNO R4 WiFi dry-run firmware handler (`3c463db`)
  - **Verified live end-to-end on Render + Physical UNO R4 WiFi:** `ON` dry-run acknowledged in **`8902 ms`**, `OFF` dry-run acknowledged in **`5877 ms`**, zero TTL expirations, `Device Online` & `HTTP 201` telemetry preserved, physical `relay_status` stayed `UNKNOWN`, and `D5` actuation remained disabled (`ALLOW_PHYSICAL_RELAY_CONTROL = False`)
- [ ] **Phase 9H (Instructor-Supervised Physical Relay Control Acceptance Preparation & Final Submission Package):**
  - Prepared locked-by-default physical control implementation across backend (`ALLOW_PHYSICAL_RELAY_CONTROL = False`, `enqueue_hardware_relay_physical_command`, emergency `OFF`, contact-vs-load ACK separation), frontend (`ControlPage.tsx` unified Hardware Motor Switch + Emergency OFF + 4-state Commanded/ACK/INA219-Load/Contact-Sense cards), and firmware (`RETROGUARD_Integrated_Cloud.ino` dual compile lock `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 0 && RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF == 0`, boot-OFF pre-load, local sustained `I`/`T` cutoffs past `600 ms` startup blanking, `60 s` Wi-Fi watchdog OFF)
  - Prepared concise instructor sign-off checklist (`firmware/PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md`), handover guide (`firmware/PHASE9H_INSTRUCTOR_HANDOVER.md`), and 9:00 AM demonstration runbook (`docs/SUBMISSION_DEMO_RUNBOOK.md`); instructor completed the electrical safety checklist, physical-control branch compiled cleanly in scratch (`96,760` B flash), and activation/testing remains intentionally left to the instructor (`ALLOW_PHYSICAL_RELAY_CONTROL = False`, `D5 = INPUT`)
