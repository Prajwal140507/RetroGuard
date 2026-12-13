# RetroGuard — Integrated Arduino UNO R4 WiFi Hardware Firmware

Single combined firmware preserving the pinout and OLED design from `hardware_reference/Integrated_Sensor_Test.txt` while keeping physical relay actuation disabled (`D5` held high-Z `INPUT`) and validating every sensor channel cleanly.

## Modes (`RETROGUARD_CLOUD_TELEMETRY_ENABLED` inside `.ino`)
- **`0` (Default — Local Read-Only Diagnostic Mode):** Scans `Wire` and `Wire1`, reads INA219 (`0x40`–`0x45`), MPU6050 (`Wire1`), and DS18B20 (`D2`), renders both OLED pages (`2500 ms`), prints Serial JSON previews (`1000 ms`), and verifies Wi-Fi + `/api/v1/health` without sending hardware telemetry yet.
- **`1` (Authenticated Cloud Telemetry Mode):** Enables HTTPS `POST /api/v1/telemetry` (`retroguard-hw-001`, `source: "hardware"`, `X-Device-Key`, `mA -> A`, `mW -> W`, `1 g`-removed dynamic RMS vibration, `null` for missing sensors, duplicate-safe retries).

## Credentials Setup (`arduino_secrets.h`)
1. Copy `arduino_secrets.example.h` to `arduino_secrets.h` in this folder.
2. Fill in your 2.4 GHz Wi-Fi SSID/password (and your production `DEVICE_INGEST_KEY` before switching to Mode `1`).
3. `arduino_secrets.h` is excluded by `.gitignore`.
