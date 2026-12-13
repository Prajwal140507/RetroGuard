# RetroGuard — Hardware-Specific Calibration & Validation Plan (Nominal 6 V DC Motor)

> **Scope & Safety Status:** Physical Arduino UNO R4 WiFi (`retroguard-hw-001`) is transmitting authenticated live telemetry (`HTTP 201`) to Render and displaying cleanly under **LIVE HARDWARE**. Physical relay control (`D5` / `ALLOW_PHYSICAL_RELAY_CONTROL = False`) remains **disabled**, `relay_status` remains **`UNKNOWN`** unless reliable physical feedback exists, and Phase 9B/9C hardware validation proceeds only under **instructor supervision**.

---

## 1. Strict Profile Separation: `5 V` Simulator vs. Nominal `6 V` Hardware

The simulator (`retroguard-demo-001`) and physical UNO R4 WiFi (`retroguard-hw-001`) are isolated at the device, database, alert, energy, and threshold layers:

| Parameter | Simulator Profile (`retroguard-demo-001`) | Preliminary 6 V Hardware Profile (`retroguard-hw-001`) | Rationale |
| --- | --- | --- | --- |
| Overvoltage (`overvoltage_v`) | `5.60 V` | **`6.80 V`** | Prevents false overvoltage alerts on regulated `5.92–6.01 V` buck supply |
| Undervoltage (`undervoltage_v`) | `4.30 V` | **`4.80 V`** | Monitors active `6 V` rail sag without colliding with `5.92 V` operation |
| Idle Current Cutoff (`idle_current_threshold_a`) | `0.050 A` (`50 mA`) | **`0.010 A`** (`10 mA`) | Observed Motor ON current was `41.60 mA` (`0.0416 A`), which `< 50 mA` would mislabel `IDLE` |
| Overcurrent (`overcurrent_a`) | `0.85 A` | **`0.35 A`** *(preliminary)* | Sized closer to a small `~42 mA` DC motor; refine only from supervised ON baseline |
| Overtemperature (`overtemperature_c`) | `45.0 °C` | **`45.0 °C`** | Ambient observed `26.1–27.25 °C`; adjust after thermal soak check |
| Vibration Warning / Critical | `0.25 g` / `0.50 g` | **`0.25 g`** / **`0.50 g`** | Idle observed `0.0019–0.004 g`; tune after measuring normal running vibration |

---

## 2. Observed Unpowered Reading (`~1.02 V`, `0.000 A`) Investigation

When the external DC motor power supply is disconnected, the INA219 (`0x40` on `Wire`) reports approximately **`1.020–1.024 V`** and **`0.000 A`**. Without assuming a single root cause, bench multimeter verification should check:
1. **Residual Buck Output Capacitance:** Slowly decaying or residual bleeder voltage on disconnected buck converter capacitors.
2. **High-Impedance Sense Leakage:** INA219 internal `VBUS` measurement divider (`~830 kΩ` input impedance to GND) picking up small leakage via shared ground/auxiliary wiring when `VIN+` is open-circuit.
3. **Common Ground Potential:** Small voltage offset across ground return paths when main motor supply is open.

**Verification Check (Power OFF / Supply Disconnected):** Measure DC voltage with a handheld multimeter across **Buck `VOUT+ ↔ GND`** and **`INA219 VIN- ↔ GND`** to confirm whether `~1.02 V` is real residual rail voltage or floating sense impedance.

---

## 3. Distinguishing Operating States & Health Scoring Boundaries

| Observed Hardware State | Condition | Reported Status | Health Score Treatment |
| --- | --- | --- | --- |
| **Unpowered / Supply Disconnected** | `voltage < 0.65 × undervoltage_v` and `current <= idle_current_threshold_a` (`~1.02 V, 0.000 A`) | `STANDBY` (`relay_status: UNKNOWN`) | **`Insufficient data` / `Unpowered / Standby Baseline` (`health_score: null`)** — **NOT** `100/100 Healthy` and **NOT** a hardware fault |
| **Powered Idle (No Motor Load)** | `voltage >= undervoltage_v` and `current <= idle_current_threshold_a`, `0%` running samples | `IDLE` | **`Insufficient data` / `Idle Baseline (No Motor Load)` (`health_score: null`)** — awaits active motor baseline |
| **Normal Active Operation** | `running_ratio > 0`, all 4 channels valid and within `6 V` profile thresholds | `RUNNING` | Explainable `0–100` score (**`Healthy`** when stable) |
| **Sensor Error / Disconnected Wire** | Any channel sends `null` or out-of-range reading (`data_quality: partial/invalid`) | `FAULT` (if invalid) | Triggers `sensor_failure` alert; deducts data-quality points cleanly |
| **Device Offline** | Telemetry age `> offline_timeout_seconds` | `OFFLINE` | `Device offline` (`health_score: null`) |

---

## 4. Experimental AI Boundary (`1.0.0-sim-iforest`)

- The current `scikit-learn` Isolation Forest (`1.0.0-sim-iforest`) uses `voltage_dev_from_5v = |V - 5.0|` and was trained exclusively on `5 V` simulated motor data.
- Because real hardware is either unpowered (`1.02 V`, `0.000 A`) or operates around `6.0 V`, the simulated AI model naturally scores it as out-of-distribution (e.g., `Unusual Behaviour`, score `34.5`).
- **Rule:** Experimental AI results for `retroguard-hw-001` are kept strictly informational only—**they do NOT trigger hardware alerts and are NOT used as fault predictions** until clean labeled hardware baselines are collected and validated.

---

## 5. Supervised Calibration & Baseline Collection Procedure

Execute only under **instructor supervision** using the low-voltage DC bench supply (never AC mains, no fault injection):

1. **Stage A (Unpowered Multimeter Check):** With motor supply OFF, measure `INA219 VIN- ↔ GND` vs reported `~1.02 V` and inspect wiring.
2. **Stage B (Powered Rail Check — Motor Unloaded/Isolated):** Enable regulated buck rail (`~6.0 V DC`) with instructor sign-off; verify INA219 voltage matches multimeter within expected tolerance and `overvoltage_v = 6.8 V` produces zero false alerts.
3. **Stage C (Supervised Active Motor ON Baseline — ~2–3 Minutes):** Record real baseline ranges for:
   - Loaded supply voltage (`~5.92 V` previously observed)
   - Steady current draw (`mA` / `A`, e.g., `~0.0416 A`) and startup inrush peak
   - Surface DS18B20 temperature stabilization curve (`°C`)
   - Running dynamic RMS vibration (`g` via `MPU6050 Wire1`, `1 g` gravity removed)
4. **Stage D (Settings Persistence & Dataset Review):** Update `retroguard-hw-001` thresholds in **Hardware Mode → Settings** (leaving Demo Mode `5 V` untouched), export CSV/PDF baseline report, and evaluate whether a separate hardware-calibrated AI model is warranted in a future phase.
