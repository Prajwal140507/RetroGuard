#ifndef RETROGUARD_INTEGRATED_SECRETS_EXAMPLE_H
#define RETROGUARD_INTEGRATED_SECRETS_EXAMPLE_H

/*
 * RETROGUARD — Integrated Hardware Credentials Template (Arduino UNO R4 WiFi)
 *
 * SETUP IN ARDUINO IDE:
 * 1. Create `arduino_secrets.h` inside `firmware/RETROGUARD_Integrated_Cloud/`
 *    (Arduino IDE top-right '...' menu -> New Tab -> `arduino_secrets.h`).
 * 2. Paste these 3 lines and fill in:
 *      - Your 2.4 GHz Wi-Fi SSID and password.
 *      - Your production `DEVICE_INGEST_KEY` from Render (required only when
 *        RETROGUARD_CLOUD_TELEMETRY_ENABLED is changed from 0 to 1).
 * 3. NEVER commit `arduino_secrets.h` to Git (excluded by .gitignore).
 * 4. NEVER print passwords or keys to Serial Monitor or screenshots.
 */

#define SECRET_WIFI_SSID         "YOUR_WIFI_SSID"
#define SECRET_WIFI_PASS         "YOUR_WIFI_PASSWORD"
#define SECRET_DEVICE_INGEST_KEY "PASTE_PRODUCTION_DEVICE_INGEST_KEY_HERE"

#endif // RETROGUARD_INTEGRATED_SECRETS_EXAMPLE_H
