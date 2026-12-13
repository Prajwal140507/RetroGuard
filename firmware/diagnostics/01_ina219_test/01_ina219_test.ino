/*
 * RETROGUARD — Phase 9C Diagnostic 01: INA219 Voltage, Current & Power Verification
 * Board Target : Arduino UNO R4 WiFi (arduino:renesas_uno:unor4wifi)
 * Bus          : Wire (A4 SDA / A5 SCL), default address 0x40
 * Safety       : Strictly read-only. Does NOT touch relay pin D5 or actuate motor.
 */

#include <Wire.h>
#include <Adafruit_INA219.h>
#include <math.h>

namespace {

constexpr uint8_t kInaAddress = 0x40;
constexpr unsigned long kSampleIntervalMs = 1000UL;

Adafruit_INA219 g_ina219(kInaAddress);
bool g_inaReady = false;
unsigned long g_lastReadMs = 0;

bool scanForIna219() {
  Wire.beginTransmission(kInaAddress);
  if (Wire.endTransmission() == 0) {
    return true;
  }
  Serial.println("[I2C] Address 0x40 did not ACK on Wire. Scanning 0x40-0x4F...");
  for (uint8_t addr = 0x40; addr <= 0x4F; ++addr) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print("[I2C] Found I2C device at 0x");
      Serial.println(addr, HEX);
    }
  }
  return false;
}

} // namespace

void setup() {
  Serial.begin(115200);
  unsigned long waitStart = millis();
  while (!Serial && (millis() - waitStart) < 2500UL) {
    delay(10);
  }

  Serial.println();
  Serial.println("======================================================");
  Serial.println("  RETROGUARD — Diagnostic 01: INA219 (Wire, Read-Only)");
  Serial.println("  Relay/Motor GPIO D5: Untouched (Disabled)");
  Serial.println("======================================================");

  Wire.begin();
  Wire.setClock(100000UL);

  bool ack = scanForIna219();
  g_inaReady = g_ina219.begin(&Wire);

  if (ack && g_inaReady) {
    Serial.println("[INA219] PASS — Detected and initialized on Wire (0x40).");
  } else {
    Serial.println("[INA219] ERROR — Not detected on Wire. Check SDA/SCL (A4/A5), 5V/3.3V VCC, and GND.");
  }
}

void loop() {
  unsigned long now = millis();
  if (g_lastReadMs != 0 && (now - g_lastReadMs) < kSampleIntervalMs) {
    delay(20);
    return;
  }
  g_lastReadMs = now;

  if (!g_inaReady) {
    Serial.println("[INA219] INVALID — Sensor unavailable; retrying init...");
    g_inaReady = scanForIna219() && g_ina219.begin(&Wire);
    return;
  }

  float busVoltageV = g_ina219.getBusVoltage_V();
  float shuntVoltageMv = g_ina219.getShuntVoltage_mV();
  float currentMa = g_ina219.getCurrent_mA();
  float powerMw = g_ina219.getPower_mW();

  // Backend telemetry units: Volts (V), Amperes (A), Watts (W)
  float currentA = currentMa / 1000.0f;
  float powerW = powerMw / 1000.0f;
  // Clamp tiny ADC zero-offset drift around 0 mA cleanly without hiding genuine current
  if (fabsf(currentMa) < 0.05f) {
    currentA = 0.0f;
    powerW = 0.0f;
  }

  bool inBounds = !isnan(busVoltageV) && !isnan(currentA) &&
                  busVoltageV >= 0.0f && busVoltageV <= 500.0f &&
                  currentA >= 0.0f && currentA <= 100.0f;

  Serial.print("[INA219] V=");
  Serial.print(busVoltageV, 3);
  Serial.print(" V | Shunt=");
  Serial.print(shuntVoltageMv, 4);
  Serial.print(" mV | I=");
  Serial.print(currentMa, 2);
  Serial.print(" mA (");
  Serial.print(currentA, 4);
  Serial.print(" A) | P=");
  Serial.print(powerMw, 2);
  Serial.print(" mW (");
  Serial.print(powerW, 4);
  Serial.print(" W) | State=");
  Serial.print(currentMa > 1.0f ? "CURRENT_FLOW" : "IDLE_LOW_CURRENT");
  Serial.print(" | Quality=");
  Serial.println(inBounds ? "VALID" : "INVALID_OUT_OF_BOUNDS");
}
