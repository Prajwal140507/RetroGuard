/*
 * RETROGUARD — Phase 9C Diagnostic 03: DS18B20 Temperature Verification (D2)
 * Board Target : Arduino UNO R4 WiFi (arduino:renesas_uno:unor4wifi)
 * Pin          : D2 (Requires 4.7 kOhm external pull-up resistor between D2 and VCC)
 * Safety       : Strictly read-only. Does NOT touch relay pin D5 or actuate motor.
 *
 * REQUIRED LIBRARIES (Arduino IDE Library Manager):
 *   - OneWire (by Jim Studt, Paul Stoffregen, etc.)
 *   - DallasTemperature (by Miles Burton)
 *
 * DIAGNOSTIC CHECKS FOR INTERMITTENT TEMPERATURE ERRORS:
 *   1. Scans OneWire bus on D2 and prints exact 64-bit ROM address & CRC validity.
 *   2. Checks parasitic power mode and sets explicit 12-bit conversion wait (750 ms).
 *   3. Retries transient read errors cleanly and distinguishes -127.0 C (disconnected/bus noise)
 *      vs 85.0 C (unconverted power-on reset) from valid Celsius readings.
 */

#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>

namespace {

constexpr uint8_t kTempPin = 2;
constexpr unsigned long kSampleIntervalMs = 1500UL;
constexpr int kMaxReadRetries = 3;

OneWire g_oneWire(kTempPin);
DallasTemperature g_tempSensor(&g_oneWire);
DeviceAddress g_probeAddr;
bool g_hasAddress = false;
unsigned long g_lastReadMs = 0;

void printRomAddress(const DeviceAddress addr) {
  for (uint8_t i = 0; i < 8; ++i) {
    if (addr[i] < 16) Serial.print("0");
    Serial.print(addr[i], HEX);
  }
}

void scanOneWireBus() {
  Serial.print("[DS18B20] Scanning OneWire bus on D");
  Serial.print(kTempPin);
  Serial.println("...");

  g_tempSensor.begin();
  int count = g_tempSensor.getDeviceCount();
  Serial.print("[DS18B20] Devices detected: ");
  Serial.println(count);
  Serial.print("[DS18B20] Parasite power mode: ");
  Serial.println(g_tempSensor.isParasitePowerMode() ? "YES (external VCC recommended)" : "NO (normal VCC)");

  g_hasAddress = g_tempSensor.getAddress(g_probeAddr, 0);
  if (g_hasAddress) {
    bool crcOk = (OneWire::crc8(g_probeAddr, 7) == g_probeAddr[7]);
    Serial.print("[DS18B20] Probe #0 ROM=");
    printRomAddress(g_probeAddr);
    Serial.println(crcOk ? " | CRC=OK" : " | CRC=ERROR");
    g_tempSensor.setResolution(g_probeAddr, 12);
    g_tempSensor.setWaitForConversion(true);
  } else {
    Serial.println("[DS18B20] ERROR: No valid 64-bit address found on D2.");
    Serial.println("[DS18B20]   Check: 4.7 kOhm pull-up from D2 to VCC, probe VCC/GND polarity, and D2 jumper.");
  }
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
  Serial.println("  RETROGUARD — Diagnostic 03: DS18B20 on D2");
  Serial.println("  Relay/Motor GPIO D5: Untouched (Disabled)");
  Serial.println("======================================================");

  scanOneWireBus();
}

void loop() {
  unsigned long now = millis();
  if (g_lastReadMs != 0 && (now - g_lastReadMs) < kSampleIntervalMs) {
    delay(25);
    return;
  }
  g_lastReadMs = now;

  if (!g_hasAddress) {
    scanOneWireBus();
    return;
  }

  float tempC = DEVICE_DISCONNECTED_C;
  for (int attempt = 1; attempt <= kMaxReadRetries; ++attempt) {
    g_tempSensor.requestTemperaturesByAddress(g_probeAddr);
    tempC = g_tempSensor.getTempC(g_probeAddr);

    if (tempC != DEVICE_DISCONNECTED_C && fabsf(tempC - 85.0f) > 0.05f &&
        tempC >= -40.0f && tempC <= 125.0f) {
      Serial.print("[DS18B20] Temp=");
      Serial.print(tempC, 2);
      Serial.print(" C (attempt ");
      Serial.print(attempt);
      Serial.println(") | Quality=VALID");
      return;
    }
    delay(60);
  }

  if (tempC == DEVICE_DISCONNECTED_C) {
    Serial.println("[DS18B20] INVALID (-127.0 C / DEVICE_DISCONNECTED_C) — Loose D2 wire or missing 4.7k pull-up!");
    g_hasAddress = false;
  } else if (fabsf(tempC - 85.0f) <= 0.05f) {
    Serial.println("[DS18B20] INVALID (85.0 C unconverted reset) — Power drop or insufficient conversion time.");
  } else {
    Serial.print("[DS18B20] INVALID out-of-range reading: ");
    Serial.println(tempC, 2);
  }
}
