#ifndef RETROGUARD_ARDUINO_SECRETS_EXAMPLE_H
#define RETROGUARD_ARDUINO_SECRETS_EXAMPLE_H

/*
 * RETROGUARD — Hardware Secrets Template (Arduino UNO R4 WiFi)
 *
 * INSTRUCTIONS:
 * 1. Copy this file to `arduino_secrets.h` in the same folder:
 *      firmware/retroguard_uno_r4_wifi/arduino_secrets.h
 * 2. Fill in your local Wi-Fi credentials and the backend DEVICE_INGEST_KEY.
 * 3. NEVER commit `arduino_secrets.h` to Git (it is excluded by .gitignore).
 * 4. For college demonstrations, avoid personal hotspot passwords in screenshots.
 */

#define SECRET_WIFI_SSID       "YOUR_WIFI_SSID"
#define SECRET_WIFI_PASS       "YOUR_WIFI_PASSWORD"
#define SECRET_DEVICE_INGEST_KEY "PASTE_PRODUCTION_DEVICE_INGEST_KEY_HERE"

#endif // RETROGUARD_ARDUINO_SECRETS_EXAMPLE_H
