# RetroGuard — Phase 9H: Physical Relay Safety Requirements, Feedback Evaluation & Acceptance Plan

**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Device:** Arduino UNO R4 WiFi (`retroguard-hw-001`, `source="hardware"`)  
**Current Lock State:** Physical switching remains **LOCKED DISABLED** (`ALLOW_PHYSICAL_RELAY_CONTROL = False`, `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0`, `D5 = INPUT`, `relay_status = "UNKNOWN"`). Completed sensor, standalone hotspot recovery, and dry-run (`8902 ms` ON / `5877 ms` OFF) tests are **not** repeated here.

---

## 1. Known Configuration & Component Specs (From Reference Sketches & Observed Telemetry)

| Item | Specification / Assignment | Source / Observed Evidence |
| --- | --- | --- |
| **Relay Trigger Polarity** | **Active-LOW** (`RELAY_ON = LOW`, `RELAY_OFF = HIGH`) | `hardware_reference/Integrated_Sensor_Test.txt` (`L14–16`) |
| **Relay Pin (`D5`)** | Legacy test: `pinMode(5, OUTPUT); digitalWrite(5, LOW);` (permanently ON). Current firmware: `pinMode(5, INPUT)` (safe high-Z OFF) | `Integrated_Sensor_Test.txt` (`L456–458`) vs `RETROGUARD_Integrated_Cloud.ino` (`L841`) |
| **INA219** | `Wire` (`A4/A5`), address `0x40`, default `32 V / 2 A` cal (`0.1 Ω` R100 shunt max `±3.2 A` typical breakout, `0–26 V DC` bus rating) | `RETROGUARD_Integrated_Cloud.ino` (`L54`, `L350`), `HARDWARE_COMPATIBILITY_CHECKLIST.md` |
| **MPU6050** | `Wire1` (3.3 V Qwiic), address `0x68`, `±2 g`, 44 Hz DLPF, 24-sample dynamic RMS (`1 g` gravity removed) | `Integrated_Sensor_Test.txt` (`L22–25`), live telemetry (`0.003–0.004 g` idle) |
| **DS18B20 & OLED** | DS18B20 on `D2` (`OneWire` 12-bit, observed `26.1–27.25 °C`); SSD1306 `128×64` OLED on `Wire` `0x3C` | `Integrated_Sensor_Test.txt` (`L19`, `L28–31`), live runs |
| **Power & Motor Bus** | Two regulated buck converters; nominal **`~6.0 V DC`** low-voltage demonstration bus | Observed: `~1.02 V` unpowered, `6.00 V / 0.000 A` `IDLE`, earlier photo `5.92 V / 41.60 mA` (`246 mW`) ON |

---

## 2. Electrical Safety Pre-Check (Instructor Verified — Completed)

Instructor verified all 5 electrical safety requirements (handover documented in `PHASE9H_INSTRUCTOR_HANDOVER.md`):

- [x] **Boot-Glitch Pull-Up on `D5`:** Confirm external **`10 kΩ` pull-up resistor** (`D5 → 5 V`) so Active-LOW relay input stays `HIGH` (OFF) during reset/boot before firmware executes `digitalWrite(D5, HIGH)` → `pinMode(D5, OUTPUT)`.
- [x] **Relay Coil Power Isolation:** Confirm `5 V` relay coil draws power from the regulated `5 V` buck rail (not overloading the UNO onboard regulator) and confirm module optocoupler/transistor drive matches RA4M1 GPIO.
- [x] **Normally Open (`NO` + `COM`) Contact Wiring:** Confirm DC motor is wired strictly across `COM` and `NO` (never `NC`), ensuring loss of power/control always leaves the motor disconnected. Confirm zero AC mains connections.
- [x] **Anti-Parallel Flyback Diode Across DC Motor:** Verify a flyback diode (e.g., `1N4007` or Schottky) is fitted directly across motor terminals to clamp turn-OFF inductive voltage spikes and prevent I2C/Wi-Fi brownout resets.
- [x] **Motor Stall & Steady Current Ratings:** Confirm DC motor nominal voltage (`6 V`) and stall/locked-rotor current (`I_stall < 3.2 A` INA219 shunt & buck converter limit), plus steady loaded current/inrush behavior under supervised operation.

---

## 3. Evaluation: INA219-Based Motor Operation Feedback vs. Relay Contact State

Because `retroguard-hw-001` observed **`6.00 V` and `0.000 A` (`IDLE`)** in Phase 9E while `D5` was locked OFF (`INPUT`), the `INA219` bus node sits **upstream** of the switched motor load:

1. **What `INA219` Current CAN Verify (`Motor Operation`):**
   - `I > idle_current_threshold_a` (`> 0.010 A`, e.g., `~41.6 mA`) proves real current is flowing through the motor load (**Motor = `RUNNING`**) and energy accumulation (`P × Δt`) is valid.
2. **Why `INA219` Current CANNOT Equate to `Confirmed Relay Contact State`:**
   - Reading `I = 0.000 A` occurs in **multiple distinct physical cases**: (a) relay truly `OFF`, (b) relay closed `ON` while external motor supply is unplugged/browned out, or (c) relay closed `ON` with an open motor wire/brush fault.
   - Falsely setting `relay_status = "OFF"` whenever `I = 0.000 A` would mislead an operator into believing an energized relay with a broken wire is safely open.
3. **Recommended Honest Representation (No Misleading Claims):**
   - Keep **`relay_status = "UNKNOWN"`** unless a dedicated switched-node voltage/opto sense line is added across the `NO` output rail.
   - Independently report **`Commanded State` (`ON`/`OFF`)**, **`Load State` (`RUNNING`/`IDLE`/`STANDBY` from INA219)**, and trigger **contradiction safety alerts**:
     - **Critical Fault (`relay_mismatch`):** Commanded `OFF`, yet `I > 0.010 A` persists (`> 1 s`) → possible stuck/welded relay contact.
     - **Warning (`no_load_current`):** Commanded `ON`, yet `I <= 0.010 A` persists (`> 2 s`) → open motor circuit or missing motor supply.

---

## 4. Final Physical Control Acceptance Plan (After Section 2 Sign-Off)

### Required Firmware Safety Architecture (Before Unlocking `D5`)
1. **Safe Startup:** Boot sequence executes `digitalWrite(D5, HIGH)` *before* `pinMode(D5, OUTPUT)`; never stores/restores `ON` state across brownouts or reboots.
2. **Local Safety Cutoffs (Cloud-Independent):**
   - Enforce startup inrush blanking (`~500 ms`) so normal locked-rotor startup spikes do not cause nuisance trips.
   - If sustained `I > I_max_local` or `T > T_max_local`, Arduino immediately executes `digitalWrite(D5, HIGH)` (**OFF**) and latches `LOCAL_SAFETY_TRIP` regardless of Wi-Fi/Render state (requiring explicit operator reset).
3. **Emergency Shutdown:** App **OFF / Emergency Stop** supersedes any active `ON` command (`status = superseded`), and expires stale commands via short server `TTL` (`20 s`) so missed `ON` requests never execute late.
4. **Network Failure Handling:** If Wi-Fi drops or telemetry `POST` fails continuously beyond watchdog timeout (e.g., `60 s`) while energized, UNO automatically forces `D5 = HIGH` (**fail-safe OFF**).

### Supervised Physical Acceptance Sequence (Locked Until Section 2 Signed)
1. **Boot-Safe Check:** Power UNO with hotspot OFF → motor stays stopped (`NO` open).
2. **Controlled ON & Inrush:** Click app **ON** (`Hardware Mode`) → verify startup spike clears blanking cleanly, steady `V/A/W/°C/g RMS` stream to Render, and UI shows `Commanded: ON` + `Load: RUNNING`.
3. **Controlled Stop & Flyback:** Click app **OFF** → motor halts cleanly with zero OLED/I2C/Wi-Fi brownout.
4. **Network-Loss Fail-Safe:** With motor `ON`, turn hotspot OFF past watchdog (`60 s`) → confirm Arduino cuts motor **OFF** autonomously.
5. **Local Cutoff / Emergency Stop:** Trigger emergency **OFF** and verify cutoff latch prevents unintended restart.

**Instructor Approval:** `___________________________`   **Date:** `______________`
