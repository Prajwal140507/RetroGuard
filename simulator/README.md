# RetroGuard Virtual Arduino Simulator

The **Virtual Arduino Simulator** emulates an IoT-enabled Arduino UNO R4 monitoring a low-voltage DC motor demonstration unit. It communicates with the Flask backend over standard HTTP REST APIs using the exact JSON telemetry contract planned for future physical hardware—requiring **no Arduino board, COM port, sensors, or motor**.

---

## Standardized Local Development Configuration

- **Backend Port:** `5000` (`http://127.0.0.1:5000`)
- **Environment Variables:** Configured via `.env` (copied from `.env.example` at the `RetroGuard/` root):
  - `SIMULATOR_BACKEND_URL=http://127.0.0.1:5000`
  - `SIMULATOR_DEVICE_ID=retroguard-demo-001`
  - `SIMULATOR_INTERVAL_SECONDS=2.0`
  - `DEVICE_INGEST_KEY=...` (sent via `X-Device-Key`, never logged in plaintext)

---

## Supported Scenarios (13)

| Scenario ID | Simulated Behavior |
| --- | --- |
| `normal` | ~5.0 V, ~0.26 A, ~30 °C, ~0.075 g dynamic RMS vibration with realistic fluctuations |
| `overvoltage` | Supply rises above 5.6 V demonstration threshold (~5.95 V) |
| `undervoltage` | Supply sags below 4.3 V demonstration threshold (~3.85 V) |
| `overcurrent` | Heavy load current rises above 0.85 A demonstration threshold (~1.05 A) |
| `overheating` | Gradual thermal buildup above 45.0 °C using thermal inertia |
| `abnormal_vibration` | Dynamic RMS vibration rises above 0.50 g critical threshold |
| `multiple_abnormalities` | Simultaneous overvoltage, overcurrent, thermal rise, and high vibration |
| `device_disconnection` | Pauses telemetry transmission so backend marks the device offline after timeout |
| `device_reconnection` | Resumes nominal telemetry transmission and resolves offline alert |
| `missing_sensor_data` | Emits `null` on a sensor channel (`data_quality: "partial"`) |
| `invalid_sensor_readings` | Emits out-of-range values to verify backend `422` diagnostic rejection |
| `gradual_deterioration` | Progressive multi-step rise in current, temperature, and vibration |
| `appliance_off` | `relay_status: "OFF"`, `0.0 A` current, near-zero vibration, cooling toward ambient |

---

## Running Backend + Simulator Locally (Two PowerShell Terminals)

**Terminal 1 — Start Flask Backend (`http://127.0.0.1:5000`):**
```powershell
cd c:\Users\prajw\OneDrive\Desktop\RetroGuard\backend
.\venv\Scripts\python.exe run.py
```

**Terminal 2 — Start Virtual Arduino Simulator:**
```powershell
cd c:\Users\prajw\OneDrive\Desktop\RetroGuard
.\backend\venv\Scripts\python.exe -m simulator.virtual_arduino
```

### Connecting Virtual Arduino to Render Cloud Backend
Keep your local `.env` untouched and launch cloud mode via:
```powershell
.\start_cloud_simulator.ps1
```
This prompts securely for your production `DEVICE_INGEST_KEY` (stored privately in gitignored `.env.cloud`), wakes the Render free-tier backend if asleep, and streams live HTTPS telemetry to `https://retroguard-backend.onrender.com`.

### Useful Simulator CLI Flags
- `--env-file .env.cloud` — Load a separate environment file (keeps local `.env` intact)
- `--url http://127.0.0.1:5000` — Override backend URL (e.g., to point at cloud Render later)
- `--scenario overheating` — Start with a specific initial scenario
- `--interval 1.5` — Override transmission interval in seconds
- `--mode managed` — Wait silently until `POST /api/v1/simulator/start` is triggered from the UI/API
- `--count 10` — Transmit 10 cycles and exit cleanly
- Press `Ctrl+C` anytime for graceful shutdown with a session summary.
