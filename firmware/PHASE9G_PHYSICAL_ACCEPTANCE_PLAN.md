# RetroGuard — Phase 9G: Physical Motor Control Acceptance Test Plan (Pre-Actuation Gate)

**Institution:** The National Institute of Engineering (NIE), Mysuru  
**Device:** `retroguard-hw-001` (`source="hardware"`, Arduino UNO R4 WiFi)  
**Gate Status:** **PHYSICAL ACTUATION LOCKED OFF UNTIL ALL SECTIONS BELOW ARE SIGNED OFF**  
- Software dry-run command verification must pass **first** with `D5` locked as `INPUT` and `ALLOW_PHYSICAL_RELAY_CONTROL = False`.

---

## Stage 1 — Non-Actuating Software Dry-Run Acceptance (Safe Bench / Standalone)

- [ ] **Auth Guard:** Unauthenticated `POST /api/v1/devices/retroguard-hw-001/relay/dry-run` returns `401`. Direct `POST /relay` returns `403 PHYSICAL_CONTROL_DISABLED`.
- [ ] **Mode Isolation:** Simulator endpoint `/api/v1/simulator/control` rejects `retroguard-hw-001` (`403`), and dry-run endpoint rejects `retroguard-demo-001` (`403`).
- [ ] **State Distinction:** Clicking **Send Dry-Run ON (No Actuation)** on the hosted Appliance Control page moves:
  1. `Requested State` → `ON (requested)`
  2. `Arduino Acknowledged` → `delivered` → `ON (Dry-Run)` after `RETROGUARD_Integrated_Cloud.ino` ACK
  3. `Physically Confirmed` → stays **`UNKNOWN`** (motor remains unenergized!)
- [ ] **Stale TTL Guard:** While UNO is offline `> 20 s`, verify queued dry-run command automatically transitions to `expired` and is rejected (`409 COMMAND_EXPIRED`) if acked late.

---

## Stage 2 — Instructor-Supervised Physical Electrical & Safety Pre-Checks (Required Before Enabling `D5` Output)

- [ ] Confirm **active trigger polarity** of the relay module (`Active-LOW`: `LOW = ON`, `HIGH = OFF`), coil `5 V` regulated supply current, and external **`10 kΩ` pull-up** on `D5` + boot pre-load (`digitalWrite(D5, HIGH)` before `pinMode(D5, OUTPUT)`).
- [ ] Confirm motor wired strictly on **Normally Open (`NO` + `COM`)** contacts so loss of coil power always opens the motor circuit.
- [ ] Confirm **anti-parallel flyback diode** across the DC motor terminals to clamp inductive kickback during relay turn-OFF.
- [ ] Confirm DC motor stall current (`I_stall`) stays within buck converter and INA219 shunt limits (`< 3.2 A`) and capture loaded running baseline (`V`, `A`, `W`, `°C`, `g` RMS).
- [ ] Verify **physical state feedback circuit** (opto/aux readback across `NO` load rail or instructor-approved load cross-check) so `relay_status` only transitions `"ON"`/`"OFF"` from hardware proof, never GPIO write intent.
- [ ] Confirm **cloud-independent local hardware cutoffs** (local sustained overcurrent `I > I_max_local` past `~500 ms` startup blanking, local overtemperature `T > T_max_local`, and Wi-Fi loss watchdog `~60 s` auto-OFF).

---

## Stage 3 — Supervised Physical Motor Control Acceptance Tests (Future Unlock Gate Only)

To be executed **only after Stage 1 + Stage 2 sign-off under instructor supervision**:
1. **Safe Power-On Test:** Power UNO with network disconnected → confirm relay remains de-energized (`NO` open, motor motionless).
2. **Website Controlled Start & Inrush:** Click website **Motor ON** → verify authenticated delivery, motor starts smoothly, startup inrush settles cleanly without false alert lockouts, and confirmed `relay_status = ON` updates on UI.
3. **Website Controlled Stop & Flyback Check:** Click website **Motor OFF** → verify motor stops immediately without Arduino brownout/Wi-Fi reset and confirmed `relay_status = OFF`.
4. **Network-Loss Fail-Safe Test:** While motor is ON, disable hotspot past watchdog timeout → verify Arduino fails safely **OFF** without waiting for cloud intervention.
5. **Emergency / Local Cutoff Test:** Simulate software/threshold trip or pull emergency bench disconnect → verify immediate `OFF` latch and no unattended auto-restart on power/Wi-Fi restoration.
