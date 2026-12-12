#include "wifi_manager.h"
#include "retroguard_config.h"
#include <WiFiS3.h>

namespace {
const char* s_ssid = nullptr;
const char* s_password = nullptr;
unsigned long s_lastAttemptMs = 0;
unsigned long s_backoffMs = 5000UL;
bool s_modulePresent = false;
} // namespace

namespace RetroGuardWifi {

bool begin(const char* ssid, const char* password) {
  s_ssid = ssid;
  s_password = password;
  s_backoffMs = 5000UL;
  s_lastAttemptMs = 0;

  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("[WIFI] ERROR: ESP32-S3 WiFiS3 communication module not detected.");
    s_modulePresent = false;
    return false;
  }

  String fv = WiFi.firmwareVersion();
  Serial.print("[WIFI] ESP32-S3 firmware version: ");
  Serial.println(fv);
  s_modulePresent = true;

  return ensureConnected();
}

bool ensureConnected() {
  if (!s_modulePresent || s_ssid == nullptr) {
    return false;
  }

  if (WiFi.status() == WL_CONNECTED) {
    s_backoffMs = 5000UL;
    return true;
  }

  unsigned long now = millis();
  if (s_lastAttemptMs != 0 && (now - s_lastAttemptMs) < s_backoffMs) {
    return false;
  }

  s_lastAttemptMs = now;
  Serial.print("[WIFI] Connecting to SSID: ");
  Serial.println(s_ssid);

  int status = WiFi.begin(s_ssid, s_password);
  if (status == WL_CONNECTED) {
    Serial.print("[WIFI] Connected. IP: ");
    Serial.print(WiFi.localIP());
    Serial.print(" | RSSI: ");
    Serial.print(WiFi.RSSI());
    Serial.println(" dBm");
    s_backoffMs = 5000UL;
    return true;
  }

  s_backoffMs = min(s_backoffMs * 2UL, RETROGUARD_WIFI_BACKOFF_MAX_MS);
  Serial.print("[WIFI] Connection pending/retry scheduled in ");
  Serial.print(s_backoffMs / 1000UL);
  Serial.println(" s.");
  return false;
}

bool isConnected() {
  return s_modulePresent && WiFi.status() == WL_CONNECTED;
}

long getRssiDbm() {
  return isConnected() ? WiFi.RSSI() : 0;
}

} // namespace RetroGuardWifi
