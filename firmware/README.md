# RetroGuard — Arduino UNO R4 WiFi Hardware Integration & Firmware Guide

> **Current Phase (Phase 9B Passed -> Phase 9C Diagnostics):** Standalone Wi-Fi + TLS HTTPS connectivity passed on the physical **Arduino UNO R4 WiFi** (`COM7`, `115200 baud`, 2.4 GHz WPA3-Personal hotspot, `HTTP 200 OK` from Render backend after Render cold-start wake). Individual sensor diagnostics live under `firmware/diagnostics/` (`01`–`05`). Physical relay actuation (`D5`) remains **disabled** and reference sketches in `hardware_reference/` are preserved untouched.

---

## 1. Firmware Folder Structure

```text
firmware/
├── README.md                              # Architecture, IDE libraries, TLS & AI validation plan
├── HARDWARE_COMPATIBILITY_CHECKLIST.md    # UNO R4 WiFi sensor checklist & missing specifications
└── retroguard_uno_r4_wifi/
    ├── retroguard_uno_r4_wifi.ino         # Main non-blocking orchestrator & safety compile guards
    ├── retroguard_config.h                # Render host, device_id, intervals, physical bounds & sensor flags
    ├── arduino_secrets.example.h          # Template ONLY (copy to gitignored arduino_secrets.h)
    ├── wifi_manager.h / .cpp              # WiFiS3 connection, RSSI monitoring & bounded backoff reconnect
    ├── time_sync.h / .cpp                 # RA4M1 hardware RTC + NTPClient UTC ISO-8601 formatter
    ├── tls_transport.h / .cpp             # WiFiSSLClient HTTPS POST + X-Device-Key + duplicate-safe retries
    ├── telemetry_builder.h / .cpp         # ArduinoJson v7 payload serialization + null missing-sensor encoding
    └── sensor_interface.h / .cpp          # Sensor abstraction, 1 g static gravity filter & OLED stub
```

---

## 2. Standalone Cloud Architecture (UNO R4 WiFi → Render)

Once flashed and powered over USB/external 5 V DC supply, the **Arduino UNO R4 WiFi** runs autonomously with **zero** dependency on a laptop, PowerShell, Python simulator, or local Flask/React servers:

```text
[ Confirmed Sensors (Phase 9B) ]
              │
              ▼
  [ Renesas RA4M1 MCU + RTC ]
   ├─ Sensor validation + 1 g static gravity subtraction
   ├─ ArduinoJson serialization ("source": "hardware", "device_id": "retroguard-hw-001")
   └─ Monotonic sample_id ("hw-001-<epoch>-<seq>")
              │
              ▼ (WiFiS3 + WiFiSSLClient TLS 443 + Root CA verification)
[ ESP32-S3 Onboard Wi-Fi Bridge ] ──► HTTPS POST /api/v1/telemetry (Header: X-Device-Key)
                                                     │
                                                     ▼
                          [ Render Flask API (https://retroguard-backend.onrender.com) ]
                                                     │
                                                     ▼
                          [ Render PostgreSQL + Rule Health Engine + AI Insights ]
                                                     │
                                                     ▼
                          [ RetroGuard Online PWA (https://retroguard-frontend.onrender.com) ]
```

> **Note on UNO R4 Minima:** UNO R4 Minima is **not** used in this project and would have required an auxiliary USB-Serial laptop/ESP32 gateway because it lacks onboard Wi-Fi.

---

## 3. Required Arduino IDE Packages & Libraries

Install via **Arduino IDE 2.x**:

### Board Manager
1. **Arduino UNO R4 Boards** (by Arduino) — automatically bundles:
   - `WiFiS3` (`WiFiS3.h`, `WiFiSSLClient.h`, `WiFiUdp.h`)
   - `RTC` (`RTC.h` for Renesas RA4M1 hardware Real-Time Clock)
   - `Wire` (`Wire.h` supporting both 5 V `Wire` and 3.3 V Qwiic `Wire1`)

### Library Manager (`Sketch > Include Library > Manage Libraries...`)
1. **ArduinoHttpClient** (by Arduino) — HTTPS POST request/response handling over `WiFiSSLClient`
2. **ArduinoJson** (by Benoit Blanchon, v7+) — `JsonDocument` serialization matching the RetroGuard JSON contract
3. **NTPClient** (by Fabrice Weinberg) — fetches UTC Unix epoch from `pool.ntp.org` to seed the onboard RA4M1 `RTC`

### Future Sensor Libraries (Install in Phase 9B Once Breakouts Are Confirmed)
- **Adafruit INA219** + **Adafruit BusIO** (only if INA219 breakout is confirmed)
- **Adafruit MPU6050** + **Adafruit Unified Sensor** (only if MPU6050 breakout & 3.3 V/5 V bus are confirmed)
- Confirmed temperature & OLED libraries (e.g., `OneWire` + `DallasTemperature` or thermistor helper; `Adafruit_SSD1306` vs `U8g2` depending on confirmed OLED driver)
- **No PIR sensor libraries** are needed or permitted.

---

## 4. Credential Security & TLS Certificate Verification

1. Copy `firmware/retroguard_uno_r4_wifi/arduino_secrets.example.h` to `arduino_secrets.h`.
2. Fill in `SECRET_WIFI_SSID`, `SECRET_WIFI_PASS`, and the production `SECRET_DEVICE_INGEST_KEY`.
3. `arduino_secrets.h` is strictly excluded by `.gitignore` — **never** commit or print keys in serial logs or screenshots.
4. **TLS Certificate Validation:** Render serves `retroguard-backend.onrender.com` under a certificate chain rooted in **Google Trust Services (WE1 / GTS Root)**.
   - The UNO R4 WiFi ESP32-S3 co-processor includes an embedded public CA bundle (`cacrt_all.pem` in `uno-r4-wifi-usb-bridge`) containing GTS Root certificates.
   - Before deploying the sketch in Phase 9B, run `Tools > Firmware Updater` in Arduino IDE 2.x (and `File > Examples > WiFiS3 > CheckFirmwareVersion`) so the ESP32-S3 Root CA store is up to date.
   - **Never** disable TLS verification or pass `NULL` to `setCACert()`.

---

## 5. Standard Telemetry Contract & Data Isolation

Physical hardware sends the exact same API schema validated by `backend/app/validation/telemetry_schema.py`:

```json
{
  "device_id": "retroguard-hw-001",
  "sample_id": "hw-001-1797073041-12",
  "source": "hardware",
  "timestamp": "2026-12-12T17:10:00Z",
  "voltage": 5.04,
  "current": 0.28,
  "temperature": 31.2,
  "vibration": 0.064,
  "relay_status": "UNKNOWN"
}
```

### Strict Demo vs. Hardware Separation
- **Demo Mode (`retroguard-demo-001`, `source: "simulator"`):** Driven exclusively by Python Virtual Arduino & Simulator Lab controls.
- **Hardware Mode (`retroguard-hw-001`, `source: "hardware"`):** Driven exclusively by Arduino UNO R4 WiFi.
- The backend rejects cross-source writes (`400`) and blocks `/api/v1/simulator/*` endpoints against hardware devices (`403 SIMULATOR_HARDWARE_ISOLATION`).
- The frontend mode switcher (`Demo Mode` ↔ `Hardware`) keeps telemetry, energy totals (`kWh` / `₹`), alert badges, AI insights, local caches, and PDF/CSV reports strictly separated.

---

## 6. AI & Analytics Strategy for Future Real Hardware Data

- **Rule-Based Health & Energy Engine:** Immediately works with real UNO R4 WiFi telemetry (`retroguard-hw-001`) using configurable demonstration thresholds (or hardware-adjusted thresholds in Settings), timestamp-based `kWh` integration with `60 s` gap protection, and `"partial"` / `sensor_failure` alerts when unattached sensors emit `null`.
- **Experimental Isolation Forest AI Model:** Currently trained **exclusively on simulated DC motor data** (`backend/app/analytics/ai_anomaly.py`).
  - We do **not** claim real-world predictive maintenance accuracy from the simulated model.
  - **Phase 9B/9C Real-Data Plan:**
    1. Collect clean baseline real-hardware telemetry (`retroguard-hw-001`) across idle, nominal load, and normal thermal settle intervals.
    2. Inspect domain shift between simulated averages/noise (`5 V`, `0.25 A`, `29 °C`, `0.08 g`) and real DC motor measurements.
    3. Train and evaluate a dedicated `hardware`-tagged model split on real healthy vs. verified off-nominal/bench logs (without fault injection on physical hardware) before reporting hardware precision/recall metrics.

---

## 7. Mandatory Safety Rules

1. `RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED` (`0` in firmware) and `ALLOW_PHYSICAL_RELAY_CONTROL` (`False` in backend) remain **disabled**.
2. Never connect AC mains electricity; demonstrate exclusively with a supervised low-voltage DC motor setup.
3. Do not generate final wiring diagrams until every sensor specification in `HARDWARE_COMPATIBILITY_CHECKLIST.md` is confirmed.
