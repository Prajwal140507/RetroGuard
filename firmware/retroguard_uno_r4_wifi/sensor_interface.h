#ifndef RETROGUARD_SENSOR_INTERFACE_H
#define RETROGUARD_SENSOR_INTERFACE_H

#include <Arduino.h>

namespace RetroGuardSensors {

struct TelemetrySample {
  float voltageV;
  bool voltageValid;

  float currentA;
  bool currentValid;

  float temperatureC;
  bool temperatureValid;

  float vibrationG;      // Dynamic RMS acceleration magnitude in g (1 g gravity removed)
  bool vibrationValid;

  char relayStatus[10];  // "ON", "OFF", or "UNKNOWN" (read-only status; no actuation)
};

/**
 * Initialize confirmed sensor peripherals and (if enabled) OLED status display.
 * Unverified sensors remain safely stubbed (#if RETROGUARD_ENABLE_* == 0).
 */
void begin();

/**
 * Acquire one sample frame across all configured hardware channels.
 * Applies static-gravity removal helper for accelerometer readings and physical bounds checks.
 */
TelemetrySample acquireSample();

/**
 * Helper to compute dynamic RMS vibration in g from N raw 3-axis accelerometer samples (in g).
 * Subtracts mean DC magnitude (including 1 g Earth gravity at rest) before RMS calculation so
 * static resting orientation never triggers false vibration alerts.
 */
float computeDynamicRmsG(const float* axG, const float* ayG, const float* azG, size_t count);

/**
 * Update local OLED display (when confirmed and enabled in Phase 9B). No-op when disabled.
 */
void renderLocalStatus(const TelemetrySample& sample, bool wifiOk, bool cloudOk, int lastHttpCode);

} // namespace RetroGuardSensors

#endif // RETROGUARD_SENSOR_INTERFACE_H
