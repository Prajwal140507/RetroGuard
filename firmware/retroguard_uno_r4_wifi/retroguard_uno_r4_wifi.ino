/*
 * RETROGUARD — Arduino UNO R4 WiFi Telemetry Firmware (Phase 9A Architecture)
 * Project: Retrofit Module for Appliance Health and Energy Monitoring
 * Institution: The National Institute of Engineering (NIE), Mysuru
 * Tagline: Monitor. Protect. Save.
 *
 * Confirmed Hardware Target: Arduino UNO R4 WiFi (Renesas RA4M1 + ESP32-S3 WiFiS3)
 *
 * SAFETY & INTEGRATION NOTES:
 * 1. Physical relay switching is disabled (RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 0).
 * 2. Requires `arduino_secrets.h` copied from `arduino_secrets.example.h` (never commit secrets).
 * 3. Uses TLS certificate verification via WiFiSSLClient + UNO R4 WiFi Root CA store.
 * 4. Sensor flags in `retroguard_config.h` default to 0 until physical breakouts, voltage
 *    ratings, logic levels (Wire 5V vs Wire1 3.3V Qwiic), and wiring are confirmed in Phase 9B.
 */

#include <Arduino.h>
#include "retroguard_config.h"
#include "arduino_secrets.h"
#include "wifi_manager.h"
#include "time_sync.h"
#include "sensor_interface.h"
#include "telemetry_builder.h"
#include "tls_transport.h"

static_assert(RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 0,
              "Physical relay actuation must remain disabled.");

namespace {

unsigned long g_sampleSeq = 1;
unsigned long g_lastTxAttemptMs = 0;
bool g_cloudHealthy = false;
int g_lastHttpStatus = 0;

// Active-frame retry state (keeps identical sample_id across transient failures)
bool g_hasPendingFrame = false;
String g_pendingJson;
char g_pendingSampleId[48] = {0};
uint8_t g_pendingRetries = 0;
unsigned long g_nextRetryMs = 0;

void resetPendingFrame() {
  g_hasPendingFrame = false;
  g_pendingJson = "";
  g_pendingSampleId[0] = '\0';
  g_pendingRetries = 0;
  g_nextRetryMs = 0;
}

} // namespace

void setup() {
  Serial.begin(115200);
  unsigned long serialWaitStart = millis();
  while (!Serial && (millis() - serialWaitStart) < 2000UL) {
    delay(10);
  }

  Serial.println("====================================================");
  Serial.println("  RETROGUARD — UNO R4 WiFi Telemetry Node (Phase 9A)");
  Serial.println("  Device ID: " RETROGUARD_DEVICE_ID " | Source: " RETROGUARD_DATA_SOURCE);
  Serial.println("====================================================");

  RetroGuardTime::begin();
  RetroGuardSensors::begin();
  RetroGuardTransport::begin(
      RETROGUARD_API_HOST,
      RETROGUARD_API_PORT,
      SECRET_DEVICE_INGEST_KEY,
      nullptr // Uses ESP32-S3 built-in Root CA bundle (cacrt_all.pem)
  );

  bool wifiOk = RetroGuardWifi::begin(SECRET_WIFI_SSID, SECRET_WIFI_PASS);
  if (wifiOk) {
    RetroGuardTime::syncIfNeeded(true);
    int healthStatus = RetroGuardTransport::pingBackendHealth(RETROGUARD_HEALTH_PATH);
    g_cloudHealthy = (healthStatus == 200);
  }
}

void loop() {
  unsigned long now = millis();

  // 1. Non-blocking Wi-Fi & UTC RTC maintenance
  bool wifiOk = RetroGuardWifi::ensureConnected();
  if (!wifiOk) {
    g_cloudHealthy = false;
    return;
  }

  if (!RetroGuardTime::syncIfNeeded(true)) {
    // Wait for valid UTC NTP sync before generating telemetry timestamps
    delay(250);
    return;
  }

  // 2. If a transient HTTP error occurred, retry the SAME sample_id with bounded backoff
  if (g_hasPendingFrame) {
    if (now < g_nextRetryMs) {
      return;
    }

    Serial.print("[TX] Retrying sample ");
    Serial.print(g_pendingSampleId);
    Serial.print(" (attempt ");
    Serial.print(g_pendingRetries + 1);
    Serial.println(")...");

    RetroGuardTransport::PostResult res =
        RetroGuardTransport::postTelemetry(RETROGUARD_TELEMETRY_PATH, g_pendingJson);
    g_lastHttpStatus = res.httpStatus;

    if (res.persisted) {
      Serial.print("[TX] Persisted -> HTTP ");
      Serial.println(res.httpStatus);
      g_cloudHealthy = true;
      resetPendingFrame();
      g_lastTxAttemptMs = now;
      return;
    }

    g_cloudHealthy = false;
    g_pendingRetries++;
    if (!res.retryable || g_pendingRetries >= RETROGUARD_MAX_RETRIES) {
      Serial.println("[TX] Dropping pending frame after bounded retry limit (gap-safe energy protection active).");
      resetPendingFrame();
      g_lastTxAttemptMs = now;
    } else {
      unsigned long backoffMs = RETROGUARD_RETRY_BASE_MS << (g_pendingRetries - 1);
      g_nextRetryMs = now + backoffMs;
    }
    return;
  }

  // 3. Regular interval telemetry sampling & transmission
  if (g_lastTxAttemptMs != 0 && (now - g_lastTxAttemptMs) < RETROGUARD_TX_INTERVAL_MS) {
    return;
  }
  g_lastTxAttemptMs = now;

  RetroGuardSensors::TelemetrySample sample = RetroGuardSensors::acquireSample();

  char utcIso[24];
  if (!RetroGuardTime::formatUtcIso8601(utcIso, sizeof(utcIso))) {
    Serial.println("[TIME] Cannot format UTC timestamp; skipping frame.");
    return;
  }

  unsigned long epoch = RetroGuardTime::getUnixEpoch();
  if (!RetroGuardTelemetry::buildSampleId(epoch, g_sampleSeq, g_pendingSampleId, sizeof(g_pendingSampleId))) {
    Serial.println("[TX] Failed to format sample_id.");
    return;
  }
  g_sampleSeq++;

  if (!RetroGuardTelemetry::serializePayload(sample, g_pendingSampleId, utcIso, g_pendingJson)) {
    Serial.println("[TX] Failed to serialize JSON telemetry.");
    resetPendingFrame();
    return;
  }

  RetroGuardTransport::PostResult res =
      RetroGuardTransport::postTelemetry(RETROGUARD_TELEMETRY_PATH, g_pendingJson);
  g_lastHttpStatus = res.httpStatus;
  RetroGuardSensors::renderLocalStatus(sample, wifiOk, res.persisted, res.httpStatus);

  if (res.persisted) {
    g_cloudHealthy = true;
    Serial.print("[TX] OK ");
    Serial.print(g_pendingSampleId);
    Serial.print(" -> HTTP ");
    Serial.println(res.httpStatus);
    resetPendingFrame();
  } else if (res.retryable) {
    g_cloudHealthy = false;
    g_hasPendingFrame = true;
    g_pendingRetries = 1;
    g_nextRetryMs = now + RETROGUARD_RETRY_BASE_MS;
    Serial.print("[TX] Transient failure (status=");
    Serial.print(res.httpStatus);
    Serial.println("); retry scheduled keeping same sample_id.");
  } else {
    g_cloudHealthy = false;
    resetPendingFrame();
  }
}
