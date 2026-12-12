#include "sensor_interface.h"
#include "retroguard_config.h"
#include <math.h>
#include <string.h>

/*
 * NOTE ON PENDING HARDWARE CONFIRMATIONS (Phase 9A -> Phase 9B):
 * - UNO R4 WiFi exposes two I2C buses:
 *     * Wire  (A4/A5 headers, 5V logic)
 *     * Wire1 (onboard Qwiic/STEMMA QT JST-SH port, strictly 3.3V logic)
 * - Exact breakout models, logic levels, I2C addresses, and temperature probe type
 *   (e.g., DS18B20 vs NTC thermistor vs LM35) are pending teammate confirmation.
 * - PIR sensors are NOT part of RetroGuard and must NOT be added here.
 * - Physical relay switching is strictly disabled (RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 0).
 */

namespace {

bool isInBounds(float value, float minV, float maxV) {
  return !isnan(value) && !isinf(value) && value >= minV && value <= maxV;
}

} // namespace

namespace RetroGuardSensors {

void begin() {
  Serial.println("[SENSORS] Initializing sensor interface (Phase 9A safe mode)...");

#if RETROGUARD_ENABLE_INA219
  // Phase 9B: Initialize Adafruit_INA219 on verified Wire or Wire1 bus.
#else
  Serial.println("[SENSORS] INA219 disabled pending hardware spec confirmation (returning null).");
#endif

#if RETROGUARD_ENABLE_MPU6050
  // Phase 9B: Initialize Adafruit_MPU6050 on verified Wire (5V-tolerant breakout) or Wire1 (3.3V Qwiic).
#else
  Serial.println("[SENSORS] MPU6050 disabled pending logic-level & bus confirmation (returning null).");
#endif

#if RETROGUARD_ENABLE_TEMPERATURE
  // Phase 9B: Initialize confirmed temperature sensor driver (DS18B20 / NTC / LM35 / etc.).
#else
  Serial.println("[SENSORS] Temperature sensor disabled pending part confirmation (returning null).");
#endif

#if RETROGUARD_ENABLE_OLED
  // Phase 9B: Initialize confirmed OLED driver (SSD1306 vs SH1106) and screen geometry.
#endif

#if RETROGUARD_ENABLE_RELAY_SENSE
  // Read-only digital sense pin only; NEVER drive output relay coils remotely.
#endif
}

float computeDynamicRmsG(const float* axG, const float* ayG, const float* azG, size_t count) {
  if (axG == nullptr || ayG == nullptr || azG == nullptr || count == 0) {
    return NAN;
  }

  double sumMag = 0.0;
  for (size_t i = 0; i < count; ++i) {
    double mag = sqrt(
        static_cast<double>(axG[i]) * axG[i] +
        static_cast<double>(ayG[i]) * ayG[i] +
        static_cast<double>(azG[i]) * azG[i]);
    sumMag += mag;
  }
  double meanMag = sumMag / static_cast<double>(count); // ~1.0 g static gravity + tilt baseline

  double sumSqDynamic = 0.0;
  for (size_t i = 0; i < count; ++i) {
    double mag = sqrt(
        static_cast<double>(axG[i]) * axG[i] +
        static_cast<double>(ayG[i]) * ayG[i] +
        static_cast<double>(azG[i]) * azG[i]);
    double dyn = mag - meanMag;
    sumSqDynamic += (dyn * dyn);
  }
  return static_cast<float>(sqrt(sumSqDynamic / static_cast<double>(count)));
}

TelemetrySample acquireSample() {
  TelemetrySample sample{};
  sample.voltageV = NAN;
  sample.voltageValid = false;
  sample.currentA = NAN;
  sample.currentValid = false;
  sample.temperatureC = NAN;
  sample.temperatureValid = false;
  sample.vibrationG = NAN;
  sample.vibrationValid = false;
  strncpy(sample.relayStatus, "UNKNOWN", sizeof(sample.relayStatus) - 1);
  sample.relayStatus[sizeof(sample.relayStatus) - 1] = '\0';

#if RETROGUARD_ENABLE_INA219
  // Phase 9B: Replace with verified INA219 bus voltage (V) and current (A) acquisition.
  // sample.voltageV = ina219.getBusVoltage_V();
  // sample.currentA = ina219.getCurrent_mA() / 1000.0f;
#endif

#if RETROGUARD_ENABLE_MPU6050
  // Phase 9B: Burst-sample N accelerometer vectors (m/s^2 -> g = val / 9.80665f) and call computeDynamicRmsG().
#endif

#if RETROGUARD_ENABLE_TEMPERATURE
  // Phase 9B: Acquire temperature in degrees Celsius from confirmed sensor.
#endif

#if RETROGUARD_ENABLE_RELAY_SENSE
  // Phase 9B: Read physical sense/aux contact ONLY ("ON" or "OFF").
#endif

  // Validate acquired channels against physical sanity bounds before telemetry encoding
  sample.voltageValid = isInBounds(sample.voltageV, RETROGUARD_MIN_VOLTAGE_V, RETROGUARD_MAX_VOLTAGE_V);
  sample.currentValid = isInBounds(sample.currentA, RETROGUARD_MIN_CURRENT_A, RETROGUARD_MAX_CURRENT_A);
  sample.temperatureValid = isInBounds(sample.temperatureC, RETROGUARD_MIN_TEMP_C, RETROGUARD_MAX_TEMP_C);
  sample.vibrationValid = isInBounds(sample.vibrationG, RETROGUARD_MIN_VIBRATION_G, RETROGUARD_MAX_VIBRATION_G);

  return sample;
}

void renderLocalStatus(const TelemetrySample& sample, bool wifiOk, bool cloudOk, int lastHttpCode) {
#if RETROGUARD_ENABLE_OLED
  (void)sample;
  (void)wifiOk;
  (void)cloudOk;
  (void)lastHttpCode;
  // Phase 9B: Render compact telemetry summary & connectivity badge on confirmed OLED display.
#else
  (void)sample;
  (void)wifiOk;
  (void)cloudOk;
  (void)lastHttpCode;
#endif
}

} // namespace RetroGuardSensors
