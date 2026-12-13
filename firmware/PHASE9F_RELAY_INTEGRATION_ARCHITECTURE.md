# RetroGuard — Phase 9F: Supervised Motor Running Protocol & Physical Relay Integration Architecture

**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Device:** `retroguard-hw-001` (`source="hardware"`, Arduino UNO R4 WiFi, standalone hotspot + Render Cloud)  
**Safety Status:** **PHYSICAL RELAY CONTROL REMAINS DISABLED** (`ALLOW_PHYSICAL_RELAY_CONTROL = False`, `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0`). Do **not** alter wiring, bypass locks, or upload switching firmware until electrical ratings and safety checks pass instructor sign-off.

---

## 1. Existing Hardware & Sketch Configuration Audit

| Component / Source | Observed Assignment & Behaviour | Integration Implication |
| --- | --- | --- |
| `hardware_reference/INA219_OLED_Diagnostic.txt` | `Wire` (`A4/A5`): SSD1306 `0x3C`, INA219 default `0x40`; no relay initialization | Reference for standalone power/voltage bus diagnostics |
| `hardware_reference/Integrated_Sensor_Test.txt` | `RELAY_PIN = D5`, `RELAY_ON = LOW`, `RELAY_OFF = HIGH` (Active-LOW); `DS18B20 = D2`; `MPU6050 = Wire1 (0x68)` | Legacy sketch set `pinMode(D5, OUTPUT); digitalWrite(D5, LOW);` (permanently ON at boot) — **never reuse unattended** |
| `firmware/RETROGUARD_Integrated_Cloud/RETROGUARD_Integrated_Cloud.ino` | `D5` forced high-Z `INPUT` (`RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0`); `relay_status = "UNKNOWN"`; Mode 1 HTTPS `POST /api/v1/telemetry` every `2500 ms` | Currently preserves safe standalone cloud monitoring with zero USB/laptop dependency |
| `backend/app/routes/telemetry.py` (`L625–642`) & `config.py` (`L95`) | `POST /api/v1/devices/<id>/relay` protected by `@require_operator_auth` and locked at `403 PHYSICAL_CONTROL_DISABLED` | Auth boundary exists; requires separate command queue & device poll/ack path after safety approval |
| `frontend/src/pages/ControlPage.tsx` (`L14–167`) | `isHardwareMode` disables Demo toggle/buttons (`"Locked in Hardware Mode"`) and preserves Demo ON/OFF responsiveness | Must remain strictly isolated from `SimulatorState` when future hardware relay command UI is enabled |

---

## 2. Instructor-Supervised DC Motor Running Test Protocol (Read-Only Telemetry Capture)

Conduct **under instructor supervision** with existing Mode 1 firmware (`D5` relay actuation still disabled in software; operate motor power only through the team's supervised bench switch/circuit):

1. **Pre-Run Check (`0 s`):** Verify UNO R4 WiFi (`retroguard-hw-001`) is `Device Online` on the hosted website (`6.00 V`, `0.000 A`, `IDLE`), confirm `retroguard-hw-001` Settings hold the `6 V` profile (`6.80 V / 4.80 V / 0.010 A / 0.35 A`), and verify rigid MPU6050 + clear DS18B20 placement.
2. **Motor Startup Observation (`0–10 s`):** Energize the nominal `6 V` DC motor via the supervised bench switch and record:
   - Initial current surge / startup peak (compare handheld meter vs INA219 readings).
   - Loaded voltage sag (`V`, e.g., `~5.92 V` earlier vs actual).
   - Operating state transition on dashboard (`IDLE → RUNNING`) and rotating motor animation.
3. **Steady Loaded Run (`3–5 minutes`):** Keep the motor running continuously so `2.5 s` cloud telemetry collects **`~75–150+` steady active frames** (`150–300` total across unpowered/idle/running):
   - Record steady **Voltage (`V`)**, **Current (`mA` / `A`)**, **Power (`mW` / `W`)**, **Temperature (`°C`)** stabilization rise, and **Dynamic RMS Vibration (`g`)**.
   - Verify **Energy (`Wh`/`kWh`)** and **INR (`₹`)** counters increment monotonically without anomalous spikes or false alerts.
4. **Controlled Shutdown & Archive:** Turn OFF the motor bench switch safely → confirm status returns cleanly (`RUNNING → IDLE` or `STANDBY`), then export **CSV** and **PDF** reports from **History & Reports** (`source=hardware`, `retroguard-hw-001`) to calibrate final thresholds (`overcurrent_a`, `idle_current_threshold_a`, `vibration_warning_g`) and evaluate hardware AI baselines.

---

## 3. Target Architecture: Website ON/OFF Button ↔ Physical Relay Control

Designed to preserve standalone Mode 1 telemetry, Demo Mode isolation, and low-latency UNO R4 WiFi operation once safety gates clear:

```text
[Operator Browser (Hardware Mode)]
   │  POST /api/v1/devices/retroguard-hw-001/relay  (Bearer JWT + desired ON/OFF)
   ▼
[Render Flask Backend + PostgreSQL]
   │  Creates HardwareRelayCommand (command_id, desired_state, TTL=20s, status="pending")
   │  Returns 202 Accepted ("queued", UI shows "Awaiting Arduino Confirmation...")
   │
   ├──► [UNO R4 WiFi Mode 1 Telemetry Loop (~2.5s)]
   │       POST /api/v1/telemetry (X-Device-Key)
   │       ◄── Backend piggybacks pending_command in HTTP 201 JSON (avoids extra TLS handshake!)
   │       1. Verify command_id not expired/replayed & no local fault latched
   │       2. Apply Active-LOW D5 safely (digitalWrite HIGH before pinMode OUTPUT; external 10k pull-up)
   │       3. Sample physical feedback (aux opto sense or validated shunt signature)
   │       4. Send POST /api/v1/devices/retroguard-hw-001/relay/ack + next telemetry frame
   ▼
[Confirmed Hardware State on Website]
   ControlPage updates switch ONLY when confirmed hardware feedback arrives ("ON"/"OFF"),
   never from optimistic command assumption.
```

### Key Safety & Reliability Rules for Future Implementation
1. **Safe Boot State:** Always pre-write `digitalWrite(RELAY_PIN, HIGH)` (de-energized) *before* `pinMode(RELAY_PIN, OUTPUT)` and fit a `10 kΩ` pull-up resistor on `D5` so brownouts or power restoration **never pulse the motor ON**. Wire motor via **Normally Open (`NO` + `COM`)**.
2. **Authenticated Command Lifecycle & Anti-Replay:** Operator requests require valid Bearer JWT (`@require_operator_auth`); Arduino polling/ACK requires `X-Device-Key`. Commands expire cleanly after `20 s` TTL so missed commands never execute unexpectedly after reboot/reconnect.
3. **Piggybacked Delivery Over Existing `POST /telemetry`:** Opening a second periodic `WiFiSSLClient` TLS connection every `2 s` doubles ESP32-S3 socket load (`~1–2 s` per TLS handshake). Returning `pending_command` directly in the existing `HTTP 201` JSON telemetry response gives `≤ 2.5 s` command delivery with **zero extra TLS handshakes**.
4. **Reliable Physical State Feedback:** Never set `relay_status` from GPIO write state alone. Require an opto-isolated/voltage-divided feedback input on the switched `NO` load rail (or explicit instructor-approved `INA219` load/rail verification when feedback wiring is absent — otherwise keep `"UNKNOWN"`).
5. **Local Microcontroller Protections Independent of Cloud:**
   - **Startup Inrush Blank Window:** Allow brief motor startup transient (`~500 ms` / 1 sample) before latching sustained hardware overcurrent cutoff.
   - **Local Hardware Trip:** If sustained `I > I_max_local` or `T > T_max_local`, UNO immediately drives `D5 = HIGH` (**OFF**) locally and latches `LOCAL_SAFETY_TRIP` without waiting for Render or Wi-Fi.
   - **Network-Loss Watchdog:** If Wi-Fi drops or cloud telemetry fails consecutively beyond an instructor-approved watchdog (`e.g. 60 s`) while `relay == ON`, fail-safe **OFF** (`D5 = HIGH`) so the motor cannot stay stranded ON during an outage.

---

## 4. Remaining Blockers Before Enabling Physical Relay Switching

1. **Unrecorded Loaded Motor Ratings & Inrush Profile:** Steady loaded current, locked-rotor/stall current (`I_stall < 3.2 A` INA219 shunt limit), and startup current spike have not yet been captured in a supervised Stage C run.
2. **Relay Hardware Isolation & Flyback Verification Needed:** Confirm exact relay module trigger polarity, coil 5 V isolation from UNO regulator, presence of an **anti-parallel flyback diode** across DC motor terminals, and `10 kΩ` pull-up on `D5`.
3. **Physical State Feedback Circuit Undefined:** Current hardware lacks an aux sense line across the switched `NO` contact, so hardware cannot verify relay contact closure independently of external motor power (`relay_status` must remain `UNKNOWN` until verified).
4. **Software Safety Locks Intentionally Active:** `ALLOW_PHYSICAL_RELAY_CONTROL = False` (backend), `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0` (firmware), and `ControlPage.tsx` Hardware Mode toggle lock remain enabled until blockers 1–3 are signed off.
