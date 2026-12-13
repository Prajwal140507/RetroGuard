#ifndef RETROGUARD_CONNECTIVITY_SECRETS_EXAMPLE_H
#define RETROGUARD_CONNECTIVITY_SECRETS_EXAMPLE_H

/*
 * RETROGUARD — Connectivity Test Secrets Template (Arduino UNO R4 WiFi)
 *
 * SETUP IN ARDUINO IDE:
 * 1. Create/copy `arduino_secrets.h` in `firmware/connectivity_test/arduino_secrets.h`
 *    (in Arduino IDE, click the '...' tab menu -> New Tab -> `arduino_secrets.h`).
 * 2. Enter a 2.4 GHz Wi-Fi SSID and password (UNO R4 WiFi ESP32-S3 uses 2.4 GHz 802.11 b/g/n).
 * 3. NEVER commit `arduino_secrets.h` to Git (excluded by .gitignore).
 * 4. Do NOT put production DEVICE_INGEST_KEY or passwords into Serial prints or screenshots.
 */

#define SECRET_WIFI_SSID "YOUR_WIFI_SSID"
#define SECRET_WIFI_PASS "YOUR_WIFI_PASSWORD"

#endif // RETROGUARD_CONNECTIVITY_SECRETS_EXAMPLE_H
