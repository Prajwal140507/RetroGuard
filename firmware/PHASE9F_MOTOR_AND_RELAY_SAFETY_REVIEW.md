# RetroGuard — Phase 9F: Supervised DC Motor Validation & Physical Relay Safety Review

**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Target Hardware:** Arduino UNO R4 WiFi (`retroguard-hw-001`, `source="hardware"`)  
**Current Safety Lock Status:** **PHYSICAL RELAY CONTROL REMAINS STRICTLY DISABLED**  
- Backend: `Config.ALLOW_PHYSICAL_RELAY_CONTROL = False` (`POST /api/v1/devices/<id>/relay` returns `403 FORBIDDEN`)  
- Firmware: `#define RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED 0` (`static_assert` + `pinMode(RELAY_PIN, INPUT)` on `D5`)  
- Status Reporting: `relay_status` remains `"UNKNOWN"` until reliable physical readback is verified.

> Do **not** enable `D5` output switching, modify physical wiring, or run mains voltage until an instructor inspects the circuit and signs off on every section below.

---

## 1. Relay Module Electrical & Logic Specifications (Verify Before Any Output Drive)

Derived from `hardware_reference/Integrated_Sensor_Test.txt`: pin `D5`, assumed **Active-LOW**. Before enabling relay drive in any future firmware:
1. **Coil & Driver Stage:** Confirm whether the relay board uses an optocoupler input (`IN` sink current vs 5 V RA4M1 GPIO capability) and a `5 V` DC coil driven from the regulated 5 V buck rail (never overload the UNO onboard linear regulator).
2. **Active Polarity & Boot Glitch Prevention:**
   - With Active-LOW modules (`LOW` = energized, `HIGH` = de-energized), calling `pinMode(D5, OUTPUT)` *before* `digitalWrite(D5, HIGH)` causes a brief unwanted `LOW` pulse at power-on that clicks the motor ON!
   - **Mandatory Safe Sequence (when ever enabled):** Enable an external `10 kΩ` pull-up resistor on `D5` → call `digitalWrite(D5, HIGH)` *first* (idle/OFF) → then `pinMode(D5, OUTPUT)`.
3. **Inductive Flyback Protection:** Low-voltage DC motor windings produce inductive voltage spikes (`L · dI/dt`) on relay turn-OFF that can reset the RA4M1/ESP32-S3 or pit relay contacts. Verify an anti-parallel **flyback diode (e.g. `1N4007` or Schottky)** is placed across the DC motor terminals (plus optional `0.1 µF` ceramic EMI capacitor) before any switching tests.
4. **Contact Ratings & Mains Isolation:** Confirm relay contacts (`COM / NO / NC`) are rated cleanly for the low-voltage `~6 V DC` demonstration motor, and wire the motor on the **Normally Open (`NO`)** terminal so loss of coil power defaults the motor to **OFF**. Never connect AC mains.

---

## 2. Low-Voltage DC Motor Ratings & Sensor Compatibility

Preliminary bench observations (`hardware_reference` & live Phase 9E):
- Regulated unloaded rail observed: **`6.00 V`, `0.000 A`, `0.00 W`** (`IDLE`, dynamic RMS `0.003 g`).
- Earlier active reference photograph: **`5.92 V`, `41.60 mA` (`0.0416 A`), `246.00 mW`** (`26.1 °C`).
- Before enabling switching, record from the motor datasheet or supervised Stage C bench test:
  - **Nominal & Maximum DC Voltage:** (`~6.0 V DC`)
  - **Steady Running Current:** (`~40–60 mA` expected; confirm actual loaded value)
  - **Stall / Locked-Rotor Current (`I_stall`):** Must remain safely within the buck converter limit, relay contact limit, and INA219 `±3.2 A` (`0.1 Ω` shunt) range (`< 3.2 A`).
  - **Thermal & Mounting Limits:** Confirm DS18B20 probe placement does not obstruct the motor shaft and MPU6050 Qwiic board is rigidly mounted to measure housing vibration rather than loose wire movement.

---

## 3. Startup Behaviour & Inrush Current Handling

When a DC motor starts from rest (`ω = 0`), back-EMF is zero, so initial current spikes briefly to `V_supply / R_armature` (commonly `2×–5×` steady running current for `~50–300 ms`) alongside a brief shaft torque vibration spike:
- **Preventing False Overcurrent / Vibration Trips:**
  - Keep preliminary `overcurrent_a` (`0.35 A`) above typical sub-amp startup spikes OR validate actual peak startup reading during Stage C.
  - Because firmware samples sensors every `1000 ms` and transmits every `2500 ms`, verify whether a transient startup sample triggers false `overcurrent` / `abnormal_vibration` alerts in `alert_service.py`; if needed later, require **2 consecutive readings** (or a `~2 s` startup grace window) before asserting active motor fault alerts.

---

## 4. Command Authentication & Strict Demo / Hardware Isolation

Before any future hardware control path could ever be unlocked:
- **Strict Separation:** Demo Mode endpoints (`POST /api/v1/simulator/control`, `start_cloud_simulator.ps1`) MUST remain rejected (`403 SIMULATOR_HARDWARE_ISOLATION`) for `retroguard-hw-001`.
- **Authenticated Command Channel:** Hardware relay commands (`POST /api/v1/devices/retroguard-hw-001/relay`) already require valid Bearer JWT via `@require_operator_auth` (`401` if missing/expired) and currently return `403` because `ALLOW_PHYSICAL_RELAY_CONTROL = False`.
- **Idempotency & Replay Protection:** Any future hardware command queue must carry a unique `command_id` with short server-side TTL (e.g., `15–30 s`) so stale queued `ON` commands never execute minutes later after an Arduino reboot or Wi-Fi reconnect.

---

## 5. Confirmed Physical State Feedback (Eliminating Open-Loop Guessing)

Currently, RetroGuard truthfully reports **`relay_status: "UNKNOWN"`** because `D5` is an output pin with no electrical feedback circuit:
- **Rule:** Never report `relay_status = "ON"` or `"OFF"` on real hardware purely from writing `LOW`/`HIGH` to `D5` or receiving an API command.
- **Confirmed Feedback Options (Require Hardware Team Confirmation):**
  1. **Electrical Aux Sense Input:** Route an opto-isolated / voltage-divided sense line from the switched motor node (`NO` contact output vs `GND`) to a digital input (`5 V`-tolerant) so the UNO R4 WiFi reads actual energized voltage.
  2. **INA219 Bus/Current Cross-Check:** Confirm `V_motor` (`~5.9–6.0 V`) and active current (`> idle_current_threshold_a`) only after actuation — note that if the motor supply switch itself is off, INA219 alone distinguishes unpowered vs active load, not relay coil contact closure without load.
- Until a physical feedback mechanism is verified under instructor supervision, **`UNKNOWN` must be preserved**.

---

## 6. Network Failure, Watchdog & Fail-Safe Off-State Handling

Real hardware switching over Wi-Fi/HTTPS introduces failure modes that a local simulator does not have:
1. **Power-Up / Brownout Default:** Hardware must ALWAYS boot **de-energized (`OFF`)**; never store `last_relay_state = ON` in EEPROM/flash to auto-start a physical motor unattended after a blackout.
2. **Wi-Fi / Render Loss While Motor Is Running:**
   - Clearly decide & document with the instructor: if Wi-Fi or HTTPS command polling drops for `> T_watchdog` (e.g. `30–60 s`) while energized, should the UNO **fail-safe OFF** automatically (preventing an unreachable motor from staying ON if the user clicks Stop during an outage) OR allow bounded local thermal/overcurrent hardware auto-cutoff (`T > overtemperature_c` / `I > overcurrent_a` local latch-OFF without waiting for the cloud)?
   - Regardless of remote commands, **local microcontroller safety cutoff** should never depend on cloud connectivity.
3. **Bounded Polling & Command Latency:** Hardware must never rely on continuous `200 ms` tight HTTPS polling against Render Free tier; keep interval safe (`>= 2000–2500 ms`) and fail cleanly on `HTTP != 200` / TLS timeout without toggling `D5`.

---

## 7. Sign-Off Gate Before Unlocking Relay Control

All boxes below must pass **under instructor supervision** before any firmware relay unlock is even planned:
- [ ] Stage A (`~1.02 V`) & Stage B (`6.00 V` idle) multimeter readings verified against INA219.
- [ ] Stage C supervised active `6 V` DC motor run (`2–5 min`) completed with manual bench switch (`D5` still disabled) — voltage, current, startup spike, temperature, vibration recorded and `150–300` frames exported.
- [x] Dual-network `device_offline` alert generation & auto-resolution verified live on Render PostgreSQL *(PASSED — Reported Live Cloud Verification)*.
- [ ] Relay coil current, active-LOW polarity, pull-up resistor, NO wiring, and flyback diode verified on the physical circuit by the instructor.
- [ ] Confirmed feedback wiring & network-loss fail-safe policy approved in writing by project supervisor.

---

## 8. Codebase Readiness Audit (Firmware, Backend & Appliance Control Page)

| Layer | File Reviewed | Current Behaviour (Verified) | Future Prerequisite (After Safety Sign-Off Only) |
| --- | --- | --- | --- |
| **Firmware** | `firmware/RETROGUARD_Integrated_Cloud/RETROGUARD_Integrated_Cloud.ino` (`L18–20`, `L789`, `L841`) vs `hardware_reference/Integrated_Sensor_Test.txt` (`L14–16`, `L456–460`) | `D5` safely locked as high-Z `INPUT`; `relay_status` hardcoded `"UNKNOWN"`; no command polling yet *(legacy reference sketch permanently drove `D5 = LOW` at boot)* | Pre-set `digitalWrite(D5, HIGH)` before `pinMode(D5, OUTPUT)` (+ `10 kΩ` pull-up), read physical feedback pin/shunt signature, enforce local `I > I_max` / `T > T_max` auto-cutoff independent of cloud |
| **Backend** | `backend/app/config.py` (`L95`) & `backend/app/routes/telemetry.py` (`L625–642`) | `ALLOW_PHYSICAL_RELAY_CONTROL = False`; `@require_operator_auth` endpoint `POST /api/v1/devices/<id>/relay` returns `403 PHYSICAL_CONTROL_DISABLED` | Dedicated `HardwareRelayCommand` model (`command_id`, short TTL, `pending/confirmed/expired`), `X-Device-Key` device poll/ack endpoint, Demo-vs-Hardware isolation preserved |
| **Frontend Control UI** | `frontend/src/pages/ControlPage.tsx` (`L14–167`, `L200–208`) & `frontend/src/hooks/useRetroGuardData.ts` (`L569–579`) | `isHardwareMode` disables Demo toggle & buttons (`"Locked in Hardware Mode"`), preserves optimized Demo ON/OFF switch, displays `ALLOW_PHYSICAL_RELAY_CONTROL = false` banner | Dedicated authenticated Hardware Relay button showing `"Awaiting Physical Confirmation..."`; confirmed switch state updates **only** after device-confirmed `relay_status` telemetry arrives |

---

## 9. Instructor-Supervised Execution Sequence (Small Step-by-Step Order)

1. **Step 1 — Power-OFF Electrical & Mechanical Inspection (Next Step):** Instructor verifies buck rail voltages, `5 V` relay module logic/coil wiring, **NO** contact selection, presence of motor flyback diode, `INA219` series orientation, and rigid `MPU6050`/`DS18B20` mounting (`D5` remains unpowered/disconnected from motor switching).
2. **Step 2 — Multimeter Check (`~1.02 V` unpowered & `6.00 V` unloaded rail):** Confirm INA219 matches handheld DC multimeter within tolerance.
3. **Step 3 — Read-Only Loaded DC Motor Run (`2–5 min`, Manual Bench Switch Only):** Measure actual steady current, startup inrush peak, loaded voltage sag, surface `°C` curve, and dynamic RMS vibration (`g`); export `150–300` `source="hardware"` telemetry samples.
4. **Step 4 — Relay Bench Test & Feedback Design (Before Unlocking Website Control):** Measure relay coil current & polarity without motor load, confirm `NO` contact flyback protection, and implement hardware state readback + local fail-safe protection before enabling authenticated remote switching.
