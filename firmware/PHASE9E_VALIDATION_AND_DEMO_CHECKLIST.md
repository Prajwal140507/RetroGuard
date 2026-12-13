# RetroGuard — Phase 9E: Final Hardware Validation, Standalone Operation & Demo Checklist

**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Tagline:** Monitor. Protect. Save.  
**Hardware Device ID:** `retroguard-hw-001` (`source="hardware"`)  
**Demo Device ID (Isolated):** `retroguard-demo-001` (`source="simulator"`)  
**Safety Policy:** Physical relay control (`D5` / `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0` / backend `ALLOW_PHYSICAL_RELAY_CONTROL = False`) remains **disabled**. Never connect household AC mains or inject physical faults. Execute bench tests only under **instructor supervision**.

---

## 1. Firmware Standalone Audit Summary (`firmware/RETROGUARD_Integrated_Cloud/RETROGUARD_Integrated_Cloud.ino`)

| Standalone Requirement | Inspected Code Behaviour | Status |
| --- | --- | --- |
| **No USB Serial Blocker** | `while (!Serial && (millis() - waitSerial) < 2500UL) delay(10);` continues boot cleanly after `≤ 2.5 s` with no laptop attached | **Verified in code** |
| **Auto-Boot into Cloud Mode** | `#define RETROGUARD_CLOUD_TELEMETRY_ENABLED 1` boots straight into `setup()` → RTC/I2C/Wi-Fi/SNTP → `loop()` cloud POST every `2500 ms` | **Verified in code** |
| **Safe Relay Lock on Power-Up** | `static_assert(RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 0)` + `pinMode(RELAY_PIN, INPUT)` keeps `D5` high-impedance | **Verified in code** |
| **Unique Sample IDs Across Reboots** | `hw-001-<unix_epoch>-<g_sampleSeq>` gated on `t.getYear() >= 2024` prevents `409` collisions after power loss | **Verified in code** |
| **Bounded Wi-Fi Reconnect** | `maintainWifi()` retries every `5 s → 10 s → 20 s → 30 s` max backoff until hotspot returns *(OLED briefly pauses ~10 s per attempt during synchronous `WiFi.begin()`)* | **Verified in code (minor caveat)** |
| **Render Cold-Start Wake Tolerance** | Boot `sendHttpsGetHealth()` uses `65 s` × 2 attempts; `sendHttpsTelemetry()` uses `15 s` × 3 retries (`1 s`/`2 s`) — if Render wakes mid-session after 15 min idle, 1–2 frames may drop cleanly before auto-recovering | **Verified in code (minor caveat)** |
| **Sketch Copy Hygiene Warning** | Repo root `RETROGUARD_Integrated_Cloud/` holds an older **Mode 0** copy (`RETROGUARD_CLOUD_TELEMETRY_ENABLED 0`). Always open `firmware/RETROGUARD_Integrated_Cloud/` when compiling | **Note for team** |

---

## 2. Instructor-Supervised Pre-Power Bench Checklist (Pending Physical Sign-Off)

Execute with external motor supply **OFF** before applying power:
- [ ] Confirm **physical relay control disabled** (`D5` unactuated, `relay_status: "UNKNOWN"`).
- [ ] Confirm circuit uses only the regulated **low-voltage DC bench / buck supply (~`6 V DC`)**, zero AC mains wiring.
- [ ] Verify common ground continuity, buck converter polarity, INA219 `VIN+`/`VIN-` series wiring (`0x40` on `Wire`), SSD1306 (`0x3C` on `Wire`), MPU6050 (`0x68` on `Wire1` Qwiic), and DS18B20 pull-up (`D2`).
- [ ] Confirm `retroguard-hw-001` thresholds in **Hardware Mode → Settings** on `https://retroguard-frontend.onrender.com/` match the `6 V` profile (`Overvoltage = 6.80 V`, `Undervoltage = 4.80 V`, `Idle Current Cutoff = 0.010 A`, `Overcurrent = 0.35 A` preliminary, `Overtemperature = 45.0 °C`, `Vibration Warning/Critical = 0.25 g / 0.50 g`).

---

## 3. Sensor & Hardware Measurement Validation Matrix (Pending Bench Execution)

| Stage | Physical Condition | Multimeter / Reference Check | Expected Hardware Reading (`OLED` & Website) | Pass? |
| --- | --- | --- | --- | --- |
| **Stage A — Unpowered Motor Rail** | UNO R4 WiFi powered (5 V USB adapter/bank); motor DC supply **OFF** | Measure `Buck VOUT+ ↔ GND` and `INA219 VIN- ↔ GND` (`~1.02 V` check) | `~1.02 V` (or observed baseline), `0.000 A`, `0.00 W`, ambient `°C`, idle RMS `< 0.01 g` | [ ] |
| **Stage B — Powered Idle Rail (Unloaded)** | Enable regulated `~6.0 V DC` rail; motor disconnected / idle | Compare multimeter DC volts vs INA219 `V` | `~5.9–6.1 V`, `0.000 A`, `0.00 W`, **zero** overvoltage alert | [ ] |
| **Stage C — Supervised DC Motor ON (2–3 min)** | Instructor-approved low-voltage DC motor running normally | Compare multimeter voltage & clamp/in-line mA vs INA219; feel housing vs DS18B20 | `~5.9 V`, `~0.04 A` (`~42 mA`, `~0.25 W`), smooth `°C` trend, elevated dynamic RMS vibration (`g` > idle) | [ ] |
| **Stage D — Sensor & Disconnect Checks (Software/Wire Check Only)** | Disconnect motor power *safely* or pause telemetry > `offline_timeout_seconds` | Observe dashboard & alerts (no physical fault injection) | Energy `Wh`/`kWh` pauses cleanly across gap without phantom jump | [ ] |

---

## 4. Operating State & Health Classification Verification Matrix

Verify all five states appear accurately under **Hardware Mode (`retroguard-hw-001`)** on the hosted website:

| Condition | Expected `operating_status` | Expected `health_status` / Label | Expected `relay_status` & Alerts | Pass? |
| --- | --- | --- | --- | --- |
| **Unpowered** (`~1.02 V`, `0.000 A`) | `STANDBY` | `insufficient_data` — **`Unpowered / Standby Baseline`** (`health_score: null`) | `UNKNOWN`; **no** fault or AI alert | [ ] |
| **Powered Idle** (`~6.0 V`, `≤ 0.010 A`) | `IDLE` | `insufficient_data` — **`Idle Baseline (No Motor Load)`** (`health_score: null`) | `UNKNOWN`; awaits active load | [ ] |
| **Normal Active Motor ON** (`~5.92 V`, `> 0.010 A`, ≥ 5 steady frames) | `RUNNING` | `normal` (`Healthy`, explainable `0–100` score) | `UNKNOWN`; energy accumulates `P × Δt` | [ ] |
| **Device Offline** (UNO unplugged > `offline_timeout_seconds`) | `OFFLINE` | `device_offline` (`Device offline`, `health_score: null`) | `device_offline` alert triggered; resolves on reconnect | [ ] |
| **Abnormal / Partial Channel** (unplugged single sensor or out-of-threshold value) | `RUNNING`/`FAULT` | Deducts data quality / threshold factor transparently | `sensor_failure` or configured threshold alert; AI stays informational | [ ] |

---

## 5. Hardware Baseline Data Collection & AI Calibration Plan

1. Collect **at least 150–300 clean valid frames** across supervised Stage A (`unpowered`), Stage B (`powered idle`), and Stage C (`normal 6 V DC motor running` over 5–10 minutes) under `retroguard-hw-001`.
2. Export CSV & PDF reports from **History & Reports** (filtered strictly to `source=hardware`, `retroguard-hw-001`) as documented evidence.
3. Compute empirical `min / max / mean / std` for loaded voltage, steady running current, ambient-to-steady temperature delta, and dynamic RMS vibration.
4. Keep `1.0.0-sim-iforest` clearly labeled as **trained on 5 V simulated data (informational only on Hardware Mode)**; do not retrain on unvalidated hardware readings or claim predictive failure accuracy until a dedicated hardware-only evaluation split is verified in a future phase.

---

## 6. Laptop-Independent & Network Recovery Verification

Run with **laptop powered off / unplugged from UNO R4 WiFi**:
- [x] **No-Serial Standalone Boot (`PASSED` — Reported Physical Test):** Powered UNO R4 WiFi from independent power supply over mobile hotspot (no USB COM port, Arduino IDE, PowerShell, local backend, Virtual Arduino simulator, or Antigravity) → Arduino authenticated with Render and hosted RetroGuard app displayed live hardware readings.
- [ ] **Power-Restoration Auto-Recovery *(Pending)*:** Unplug UNO power `30 s`, restore power → Arduino automatically rejoins the 2.4 GHz mobile hotspot, syncs RTC UTC via NTP, wakes Render backend if asleep, and resumes `HTTP 201` telemetry with fresh `hw-001-<epoch>-<seq>` IDs.
- [x] **Hotspot Drop & Reconnect (`PASSED` — Reported Physical Test):** Toggled mobile hotspot OFF and ON without pressing Reset → dashboard showed `Device Offline`, `API Offline`, and cached dashboard, then Arduino auto-reconnected and resumed live `6.00 V`, `0.000 A`, `26.8 °C`, `0.003 g` (`IDLE`, `UNKNOWN` relay, `Insufficient Data`).
- [x] **Live Backend `device_offline` Alert Trigger & Auto-Resolve (`PASSED` — Reported Cloud Verification):** Verified on Render that `Device Offline` alert generated when telemetry stopped while Cloud API remained connected, Arduino auto-reconnected when hotspot returned, fresh hardware telemetry resumed, and the `Device Offline` alert automatically transitioned to `Recovered / Resolved`.
- [ ] **Alert Accuracy Verification *(Pending)*:** Under saved `6 V` thresholds (`6.80 V / 4.80 V / 0.010 A`), verify zero false overvoltage, idle, or simulator-AI alerts during active Stage C motor operation; verify missing/partial sensor channels trigger informative data-quality notices rather than `0.000` false normals.
- [ ] **20–30 Minute Soak *(Pending)*:** Keep `2.5 s` telemetry streaming over hotspot; verify `24 req/min` stays well below rate limits (`120 req/min`) and Render Free backend stays responsive for presentation.

---

## 7. Mobile PWA Installation & Live Monitoring Verification

On a smartphone connected to the internet (no laptop required):
- [ ] Open `https://retroguard-frontend.onrender.com/` in mobile Chrome (Android) or Safari (iOS).
- [ ] Install PWA (`Install app` / `Add to Home Screen`) → verify RetroGuard shield icon (`RetroGuard`), emerald `#10B981` theme color, and `standalone` full-screen launch without browser URL bar.
- [ ] Sign in as Operator → verify live Hardware Mode (`retroguard-hw-001`) charts, rotating/stopped motor animation, alert badge, and PDF/CSV download cleanly at mobile viewport widths (`360–430 px`) with zero horizontal overflow.

---

## 8. Final Project Demonstration Checklist (NIE Mysuru)

1. **Before Audience Arrives (~5 min early):**
   - Enable 2.4 GHz mobile hotspot and power the UNO R4 WiFi (`retroguard-hw-001`) via standalone 5 V USB supply (keep motor supply supervised/ready).
   - Open `https://retroguard-frontend.onrender.com/` on laptop projector & mobile PWA, wake Render (`HTTP 200`), sign in once as Operator, and confirm **Hardware Mode** shows `Device Online`.
   - *(Optional secondary tab)* If demonstrating fault scenarios and fast **ON/OFF** motor simulation that shouldn't be physically injected on real hardware, start `.\start_cloud_simulator.ps1` and switch cleanly to **Demo Mode (`retroguard-demo-001`)**.
2. **During Live Demo:**
   - **Real Hardware Segment (`Hardware Mode`):** Show OLED + live website updating in real time over HTTPS from standalone Arduino (`~1.02 V` standby vs supervised `~6 V` motor ON reading, dynamic RMS vibration, energy cost in ₹, `UNKNOWN` physical relay safety lock).
   - **Smart Analytics & Simulation Segment (`Demo Mode` / Presentation Mode):** Trigger software-only faults (`Overvoltage`, `Overheating`, `Abnormal Vibration`), show alert deduplication, health score drop, experimental `scikit-learn` AI insights, and optimized ON/OFF recovery — explicitly noting Demo Mode vs Hardware Mode separation and non-medical/non-certified prototype scope.
   - **Export Proof:** Download one live CSV/PDF report showing `Monitor. Protect. Save.` and NIE Mysuru branding.
