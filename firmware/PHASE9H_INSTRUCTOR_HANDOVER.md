# RetroGuard — Phase 9H: Final Code Review & Instructor Supervised Acceptance Handover

**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Target Device:** `retroguard-hw-001` (`source="hardware"`, Arduino UNO R4 WiFi, Nominal `6 V` DC Motor Demo)  
**Safety Lock Status:** **ALL PHYSICAL ACTUATION LOCKS REMAIN ACTIVE (`0` / `False`)**  
- No firmware was uploaded, no changes were deployed to Render, and physical switching stays disabled for explicit instructor activation and supervision.

---

## 1. Final Code Review Summary (Safety Locks & Protections Verified)

| Layer | Reviewed File(s) & Symbols | Verified Behaviour & Safety Guarantees |
| --- | --- | --- |
| **Firmware (`D5` Dual Lock)** | `firmware/RETROGUARD_Integrated_Cloud/RETROGUARD_Integrated_Cloud.ino` (`L17–24`, `L54–56`, `L884–960`) | Both `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED` (`0`) and `RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF` (`0`) must equal `1` (enforced by `static_assert`). While `0`, `initRelaySafeOff()` sets `pinMode(D5, INPUT)`, refusing any `"physical"` cloud command. When armed (`1`), `initRelaySafeOff()` pre-writes `digitalWrite(D5, HIGH)` (*Active-LOW OFF*) **before** `pinMode(D5, OUTPUT)`. |
| **Firmware Local Cutoffs & Watchdog** | `enforceLocalSafetyAndWatchdog()` (`L924–957`) | Runs every sensor cycle independently of Wi-Fi: (1) `600 ms` startup inrush blanking (`kMotorInrushBlankMs`), (2) sustained `I > 0.35 A` (2 consecutive samples) or `T > 45.0 °C` forces immediate `RELAY_OFF` + `g_localSafetyTrip` latch, (3) `60 s` without cloud `201` telemetry (`kNetworkWatchdogOffMs`) forces fail-safe `OFF`. `OFF` / Emergency Stop always bypasses `ON` latch safely. |
| **Backend Lock & Isolation** | `backend/app/config.py` (`L95`), `backend/app/services/relay_command_service.py`, `backend/app/routes/telemetry.py` (`L626–658`) | `Config.ALLOW_PHYSICAL_RELAY_CONTROL = False` keeps `POST /api/v1/devices/<id>/relay` returning `403 PHYSICAL_CONTROL_DISABLED`. When armed (`True`), enforces `@require_operator_auth`, rejects Demo devices (`403 SIMULATOR_HARDWARE_ISOLATION`), enforces `10–30 s` TTL expiration, supersedes pending `ON` on `emergency_stop=True`, and separates `acknowledged` from contact-`confirmed`. |
| **Frontend Control UI** | `frontend/src/pages/ControlPage.tsx`, `frontend/src/hooks/useRetroGuardData.ts`, `frontend/src/services/api.ts` | Reuses existing ON/OFF switch UI (`Physical DC Motor ON / OFF Switch` + `Emergency OFF`), locked disabled when `physical_relay_control_enabled === false`. Tracks **1. Commanded State**, **2. Arduino ACK**, **3. INA219 Motor Load (`RUNNING`/`IDLE` with live `A` & `W`)**, and **4. Relay Contact Sense (`UNKNOWN` unless contact sense wired)** cleanly. |

---

## 2. Verification Evidence (Pre-Handover Checks)

- **Locked Workspace Firmware Compile (`arduino-cli`, compile-only):** `0` errors (`110,676` B flash `42%`, `10,704` B RAM `32%`) with `D5 = INPUT` lock active.
- **Physical-Control Branch Compile (Isolated Scratch Copy with both locks `= 1`, compile-only, deleted after check):** `0` errors (`96,760` B flash `36%`, `10,436` B RAM `31%`) — verified `initRelaySafeOff()`, `setPhysicalRelaySafe()`, `enforceLocalSafetyAndWatchdog()`, and physical command ACK code compile cleanly.
- **Backend & Simulator Pytest Suite:** Verified full suite including `test_hardware_dry_run_command_flow_security_and_isolation` and `test_gated_physical_relay_flow_emergency_stop_and_lock_enforcement` (default `403` lock, `emergency_stop`, `rejected` trip ACK, `confirmed` vs `acknowledged` `UNKNOWN` separation).
- **Frontend Production Build:** TypeScript (`tsc -b`) + Vite build passed cleanly with `0` exposed secrets.

---

## 3. Instructor Activation & Instant Rollback Procedure (Supervised Bench Only)

Only perform these steps **at the bench under direct instructor supervision** when ready to execute Section 4 of `PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md`:

1. **Adjust Local Thresholds if Needed (`RETROGUARD_Integrated_Cloud.ino`):**
   - Review `kLocalOvercurrentTripA` (`0.35f` A), `kLocalOvertempTripC` (`45.0f` °C), `kMotorInrushBlankMs` (`600UL` ms), and `kNetworkWatchdogOffMs` (`60000UL` ms) against your motor's actual ratings.
2. **Unlock Firmware (`c:\Users\prajw\OneDrive\Desktop\RetroGuard\firmware\RETROGUARD_Integrated_Cloud\RETROGUARD_Integrated_Cloud.ino`):**
   - Set `#define RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED 1` and `#define RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF 1` (and update the `static_assert` check accordingly), verify `arduino_secrets.h` is present, and upload via Arduino IDE (`Tools > Upload`).
3. **Unlock Backend Gate (Temporary Supervised Session Only):**
   - Set `ALLOW_PHYSICAL_RELAY_CONTROL = True` in `backend/app/config.py` (or authorized supervised backend instance) and verify `GET /api/v1/health` reports `"physical_relay_control_enabled": true`.
4. **Execute Supervised 5-Step Acceptance Sequence (`PHASE9H_PHYSICAL_RELAY_ACCEPTANCE_CHECKLIST.md` Section 4):**
   - (1) Boot with hotspot OFF → motor stays stopped (`NO` open).
   - (2) App **ON** (`Hardware Mode`) → clean start, steady `V/A/W/°C/g RMS`, `INA219 Motor Load = RUNNING`.
   - (3) App **OFF** / **Emergency OFF** → immediate halt with zero UNO/Wi-Fi brownout.
   - (4) Turn hotspot OFF past `60 s` while motor is ON → Arduino forces fail-safe **OFF** autonomously.
   - (5) Verify threshold/emergency latch stays **OFF** until explicit operator clear/stop.
5. **Immediate Rollback (Return to Safe Monitoring Mode):**
   - Revert `ALLOW_PHYSICAL_RELAY_CONTROL = False` and set `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED 0` / `RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF 0` (`pinMode(D5, INPUT)`) after testing if leaving the unit unattended.
