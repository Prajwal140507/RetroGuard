#ifndef RETROGUARD_WIFI_MANAGER_H
#define RETROGUARD_WIFI_MANAGER_H

#include <Arduino.h>

namespace RetroGuardWifi {

/**
 * Initialize the onboard ESP32-S3 Wi-Fi module via WiFiS3 and verify module health.
 * Returns true if the Wi-Fi module is present (does not block forever on router absence).
 */
bool begin(const char* ssid, const char* password);

/**
 * Maintain Wi-Fi connectivity using non-blocking bounded exponential backoff.
 * Returns true when WiFi.status() == WL_CONNECTED.
 */
bool ensureConnected();

/** Return true if currently associated with Wi-Fi and assigned an IPv4 address. */
bool isConnected();

/** Return current Wi-Fi RSSI in dBm (or 0 if disconnected). */
long getRssiDbm();

} // namespace RetroGuardWifi

#endif // RETROGUARD_WIFI_MANAGER_H
