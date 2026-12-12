# RetroGuard — Future Arduino Hardware Integration Guide

> **Current Status:** Physical Arduino hardware is **not connected or tested yet**. Software Phases 1–7 operate entirely using the Python Virtual Arduino Simulator. Do not assume any board variant or sensor wiring has been verified.

---

## 1. Board Variant Compatibility

### Option A — Arduino UNO R4 WiFi (Direct HTTPS Client)
- Includes an onboard ESP32-S3 Wi-Fi module (`WiFiS3` / `WiFiSSLClient`).
- Connects directly over HTTPS (`443`) to the hosted Render backend:
  - Target URL: `https://<your-backend>.onrender.com/api/v1/telemetry`
  - Required header: `X-Device-Key: <DEVICE_INGEST_KEY>`
  - `Content-Type: application/json`

### Option B — Arduino UNO R4 Minima (External Communication Gateway Required)
- The **UNO R4 Minima does NOT have built-in Wi-Fi or Bluetooth**.
- If the hardware team uses a UNO R4 Minima, a separate local gateway (e.g., a laptop USB-Serial Python bridge or auxiliary Wi-Fi/ESP32 bridge) must read JSON/CSV frames over USB Serial and forward them via HTTPS `POST /api/v1/telemetry` with `X-Device-Key`.

---

## 2. Standard Telemetry JSON Contract

Both the Virtual Arduino Simulator and future physical Arduino use the exact same payload:

```json
{
  "device_id": "retroguard-hw-001",
  "sample_id": "hw-001-1797073041835",
  "source": "hardware",
  "timestamp": "2026-12-12T10:30:00Z",
  "voltage": 5.02,
  "current": 0.27,
  "temperature": 30.4,
  "vibration": 0.082,
  "relay_status": "ON"
}
```

### Field & Unit Specifications
- `device_id`: Registered device identifier (`2–64` chars, distinct from `retroguard-demo-001` so hardware and demo data stay isolated).
- `sample_id`: Unique per measurement (`2–128` chars) to enable duplicate-safe retries (`409` ignored if already persisted).
- `source`: Must be `"hardware"` for physical Arduino telemetry (`is_demo` automatically becomes `false`).
- `timestamp`: UTC ISO-8601 string (`YYYY-MM-DDTHH:MM:SSZ`).
- `voltage`: Volts (`V`), valid bounds `[0, 500]`.
- `current`: Amperes (`A`), valid bounds `[0, 100]`.
- `temperature`: Degrees Celsius (`°C`), valid bounds `[-40, 200]`.
- `vibration`: **Dynamic RMS vibration magnitude in `g`**, valid bounds `[0, 20]`. **Important:** Subtract or high-pass filter the static `1 g` Earth gravity vector in firmware before sending so resting orientation is not mistaken for abnormal vibration.
- `relay_status`: `"ON"`, `"OFF"`, or `"UNKNOWN"` (reported state only).

---

## 3. Missing Data, Network Drops & Error Handling in Firmware

- **Missing Sensor Channel:** If one sensor fails to read (e.g., disconnected thermistor), send `null` for that field rather than a sentinel number like `-999` or `0`. The backend logs `data_quality: "partial"` and raises a `sensor_failure` alert.
- **Recommended Interval:** `2–5 seconds` during active demonstration (`120 req/min` rate limit per IP).
- **Network Disconnection & Retry:** Retry transient `5xx` or timeout failures with bounded exponential backoff (`1s`, `2s`, `4s`) keeping the **same `sample_id`** so the backend prevents double-counting. If the device loses Wi-Fi for longer than `MAX_ENERGY_GAP_SECONDS` (`60 s`), the backend automatically skips energy integration across the gap rather than fabricating kWh.
- **Credentials Security:** Store Wi-Fi SSID/password and `DEVICE_INGEST_KEY` in a separate `arduino_secrets.h` header listed in `.gitignore` — never commit credentials to Git.

---

## 4. Simulator-to-Hardware Transition & Safety Rules

1. Register/send frames with `device_id="retroguard-hw-001"` and `source="hardware"`.
2. Switch the Active Device ID in RetroGuard **Settings** to `retroguard-hw-001` (no frontend or backend redesign needed).
3. **Physical Relay Control Remains Disabled:** `ALLOW_PHYSICAL_RELAY_CONTROL = False` stays enforced. Cloud software does **not** replace local fuses/MCBs/thermal cutoffs, and physical relay actuation must remain disabled until electrical isolation, load ratings, and instructor supervision are formally verified.
