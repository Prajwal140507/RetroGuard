# RetroGuard — 9:00 AM Project Submission & Demonstration Runbook

**Project:** Retrofit Module for Appliance Health and Energy Monitoring (**Tagline:** *Monitor. Protect. Save.*)  
**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Hosted Website:** https://retroguard-frontend.onrender.com/  
**Cloud API Health:** https://retroguard-backend.onrender.com/api/v1/health  
**Safety Lock Status:** Physical GPIO switching (`D5`) & remote physical relay actuation remain **DISABLED** (`ALLOW_PHYSICAL_RELAY_CONTROL = False`, `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0`) pending instructor sign-off on [PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md](../firmware/PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md).

---

## 1. Verified Integrations Summary (Actual Observed Results)

| Integration Test | Actual Verified Result |
| --- | --- |
| **Individual Sensors & Relay Bench Sketches** | Verified previously by hardware team using standalone Arduino test sketches (`INA219`, `MPU6050`, `DS18B20`, `SSD1306`, relay & DC motor) |
| **Integrated Cloud Hardware Telemetry (`retroguard-hw-001`)** | Verified live `HTTP 201` HTTPS ingestion to Render (`1.02 V` unpowered standby; `6.00 V`, `0.000 A`, `26.8 °C`, `0.003 g` dynamic RMS `IDLE`; `UNKNOWN` relay; `Insufficient Data`) |
| **Standalone Laptop-Free Operation** | Disconnected UNO R4 WiFi from laptop USB (`5 V` independent supply + 2.4 GHz mobile hotspot) → streamed live telemetry to Render & phone/web dashboard with zero USB Serial, Arduino IDE, PowerShell, local backend, or simulator |
| **Automatic Wi-Fi Reconnect & Offline Alert Recovery** | Toggled hotspot OFF → showed `Device Offline` alert & cached offline UI while Cloud API stayed online; restored hotspot → Arduino reconnected autonomously and **`Device Offline` alert auto-resolved to `Recovered / Resolved`** |
| **App-to-Arduino ON/OFF Dry-Run Commands** | Website **Hardware Mode** → Arduino acknowledged **`ON` in `8902 ms`** and **`OFF` in `5877 ms`** (`0` TTL expirations), telemetry uninterrupted, **`Physically Confirmed` stayed `UNKNOWN` (no physical switching)** |
| **Software Quality & Cloud Security** | `23/23` automated pytest cases passed, TypeScript/Vite build passed, Alembic `2a9c4e7f1b03` migrated on Render PostgreSQL 18 (Free tier), `0` secrets tracked in GitHub |

---

## 2. Critical Viva Distinction: Dry-Run ACK vs. Physical Motor Switching

Explain clearly during demonstration and Q&A:
- **What IS verified (`Dry-Run Command Pipeline`):** Authenticated Operator request (`JWT`) → Render PostgreSQL (`HardwareRelayCommand`, 20 s TTL) → UNO R4 WiFi reception over TLS HTTPS → `X-Device-Key` authenticated ACK back to the website (`8.9 s` ON / `5.9 s` OFF).
- **What IS intentionally locked (`Physical Relay Actuation`):** `D5` remains safe high-Z `INPUT` (`RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0`, `ALLOW_PHYSICAL_RELAY_CONTROL = False`). **Dry-run ACK confirms cloud-to-microcontroller communication without switching physical current**; `Physically Confirmed` stays **`UNKNOWN`** until the instructor reviews Section 2 of `firmware/PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md` (`10 kΩ` boot pull-up, `NO + COM` wiring, motor flyback diode, `I_stall < 3.2 A`) and physical state feedback + local cutoffs are enabled.
- **Why `INA219` `I = 0.000 A` ≠ Confirmed `OFF` Contact:** Phase 9E observed `6.00 V / 0.000 A` while `D5` was open, proving the INA219 sits upstream; zero current verifies **no motor load current (`IDLE`/`STANDBY`)**, not relay contact state alone.

---

## 3. Concise Pre-Demo Setup (5 Minutes Before 9:00 AM)

1. Turn on your **2.4 GHz mobile hotspot** and power the UNO R4 WiFi (`retroguard-hw-001`) via its **independent 5 V USB supply** *(no laptop USB needed)*.
2. On your phone and/or demo laptop browser, open **https://retroguard-frontend.onrender.com/** *(allows Render Free tier `~20–45 s` cold start to wake cleanly before presenting)*.
3. Sign in once with **Operator Sign-In** (do not expose credentials on projector).
4. Confirm **Hardware Mode (`retroguard-hw-001`)** shows **`API Connected`** and **`Device Online`** (plus live OLED pages cycling on the circuit).
5. *(Optional for fault/simulation segment)* If demonstrating fault injection, AI anomaly scoring, and rapid motor ON/OFF animation in **Demo Mode (`retroguard-demo-001`)**, run `.\start_cloud_simulator.ps1` in PowerShell in the background—leaving **Hardware Mode** untouched.

---

## 4. Concise Live Demonstration Sequence (~4 Minutes)

1. **Part A — Standalone Physical Hardware (`Hardware Mode`):**
   - Point out the UNO R4 WiFi running untethered (only 5 V power bank/adapter + mobile hotspot), OLED cycling live sensor pages, and the hosted mobile/laptop website updating in real time (`Voltage`, `Current`, `Temperature`, `Dynamic RMS Vibration`, `Power`, `Standby/Idle Baseline` health state).
   - Open **Appliance Control** in Hardware Mode and click **Send Dry-Run ON (No Actuation)** (and **OFF**): show `Requested State` → `Arduino Acknowledged (Dry-Run)` in `~6–9 s` while `Physically Confirmed` remains safely **`UNKNOWN`**.
2. **Part B — Analytics, Fault Simulation & Reporting (`Demo Mode` / `Presentation Mode`):**
   - Switch to **Demo Mode (`retroguard-demo-001`)** (strictly isolated from hardware).
   - Demonstrate fast simulated **ON/OFF** motor animation, trigger a software-only fault (`Overvoltage` or `Overheating` in **Simulator Lab**), show deduplicated alerts, explainable health score drop (`0–100`), experimental `scikit-learn` Isolation Forest insight (`1.0.0-sim-iforest`, clearly labeled simulated-data baseline), and download a **CSV** or **PDF Report** showing **The National Institute of Engineering (NIE), Mysuru**.

---

## 5. Morning Instructor Review (Optional Unlock Gate Checklist)

Present [PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md](../firmware/PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md) for quick instructor inspection during the session:
- [ ] `10 kΩ` pull-up on `D5` (Active-LOW boot glitch protection)
- [ ] `5 V` relay coil supply isolation & opto driver check
- [ ] Motor wired on `NO + COM` (fail-open, zero AC mains)
- [ ] Anti-parallel flyback diode across DC motor terminals
- [ ] DC motor `I_stall < 3.2 A` & loaded running readings confirmed
