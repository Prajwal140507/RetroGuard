/*
 * RETROGUARD — Phase 9C Diagnostic 05: Combined Read-Only Sensor Monitoring
 * Board Target : Arduino UNO R4 WiFi (arduino:renesas_uno:unor4wifi)
 * Pin / Bus Map (Code-Derived from hardware_reference):
 *   - INA219  : Wire  (A4/A5), 0x40
 *   - SSD1306 : Wire  (A4/A5), 0x3C (128x64)
 *   - MPU6050 : Wire1 (Qwiic), 0x68 (with register wake + stop=true)
 *   - DS18B20 : D2    (OneWire + DallasTemperature)
 *   - Relay   : D5    NOT ACTUATED (kept high-Z / disabled; NEVER hardcodes Motor ON)
 *
 * REQUIRED LIBRARIES:
 *   - Built-in: Wire
 *   - Installed: Adafruit BusIO, Adafruit GFX Library, Adafruit INA219, Adafruit SSD1306
 *   - Install via Library Manager: OneWire, DallasTemperature
 *
 * NOTE: Verify Diagnostics 01-04 individually BEFORE running this combined read-only sketch.
 */

#include <Wire.h>
#include <Adafruit_INA219.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>

namespace {

constexpr uint8_t kTempPin = 2;
constexpr uint8_t kMpuAddr = 0x68;
constexpr uint8_t kOledAddr = 0x3C;
constexpr unsigned long kSensorIntervalMs = 1000UL;
constexpr unsigned long kDisplayIntervalMs = 2500UL;
constexpr size_t kVibSamples = 24;

Adafruit_INA219 g_ina219(0x40);
Adafruit_SSD1306 g_display(128, 64, &Wire, -1);
OneWire g_oneWire(kTempPin);
DallasTemperature g_tempSensor(&g_oneWire);

bool g_inaReady = false;
bool g_oledReady = false;
bool g_mpuReady = false;
bool g_tempReady = false;
DeviceAddress g_tempAddr;

// Validated sensor state (NAN when unavailable/invalid)
float g_voltageV = NAN;
float g_currentA = NAN;
float g_powerW = NAN;
float g_temperatureC = NAN;
float g_vibrationRmsG = NAN;
float g_rawAccX = NAN, g_rawAccY = NAN, g_rawAccZ = NAN;

int g_oledPage = 0;
unsigned long g_lastReadMs = 0;
unsigned long g_lastDisplayMs = 0;

bool readMpuRegs(uint8_t startReg, uint8_t* outBuf, size_t count) {
  Wire1.beginTransmission(kMpuAddr);
  Wire1.write(startReg);
  if (Wire1.endTransmission(true) != 0) return false;
  if (Wire1.requestFrom(kMpuAddr, count, true) < count) {
    while (Wire1.available()) (void)Wire1.read();
    return false;
  }
  for (size_t i = 0; i < count; ++i) {
    outBuf[i] = static_cast<uint8_t>(Wire1.read());
  }
  return true;
}

bool initMpuWire1() {
  Wire1.beginTransmission(kMpuAddr);
  if (Wire1.endTransmission() != 0) return false;

  Wire1.beginTransmission(kMpuAddr);
  Wire1.write(0x6B); // PWR_MGMT_1
  Wire1.write(0x01); // Wake with PLL clock
  if (Wire1.endTransmission(true) != 0) return false;
  delay(40);

  Wire1.beginTransmission(kMpuAddr);
  Wire1.write(0x1A); // DLPF ~44 Hz
  Wire1.write(0x03);
  (void)Wire1.endTransmission(true);

  Wire1.beginTransmission(kMpuAddr);
  Wire1.write(0x1C); // +/- 2g
  Wire1.write(0x00);
  (void)Wire1.endTransmission(true);

  uint8_t pwr = 0xFF;
  if (!readMpuRegs(0x6B, &pwr, 1) || (pwr & 0x40) != 0) return false;
  return true;
}

void acquireAllSensors() {
  // 1. INA219 (Wire)
  if (g_inaReady) {
    float v = g_ina219.getBusVoltage_V();
    float ma = g_ina219.getCurrent_mA();
    float mw = g_ina219.getPower_mW();
    float a = (fabsf(ma) < 0.05f) ? 0.0f : (ma / 1000.0f);
    float w = (fabsf(ma) < 0.05f) ? 0.0f : (mw / 1000.0f);
    if (!isnan(v) && v >= 0.0f && v <= 500.0f && !isnan(a) && a >= 0.0f && a <= 100.0f) {
      g_voltageV = v;
      g_currentA = a;
      g_powerW = w;
    } else {
      g_voltageV = NAN;
      g_currentA = NAN;
      g_powerW = NAN;
    }
  } else {
    g_voltageV = NAN;
    g_currentA = NAN;
    g_powerW = NAN;
  }

  // 2. MPU6050 (Wire1) -> dynamic RMS g (with 1 g static gravity subtracted)
  g_vibrationRmsG = NAN;
  g_rawAccX = g_rawAccY = g_rawAccZ = NAN;
  if (g_mpuReady) {
    double mags[kVibSamples];
    bool ok = true;
    int zeroFrames = 0;
    for (size_t i = 0; i < kVibSamples; ++i) {
      uint8_t buf[6] = {0};
      if (!readMpuRegs(0x3B, buf, 6)) {
        ok = false;
        break;
      }
      int16_t rx = static_cast<int16_t>((static_cast<uint16_t>(buf[0]) << 8) | buf[1]);
      int16_t ry = static_cast<int16_t>((static_cast<uint16_t>(buf[2]) << 8) | buf[3]);
      int16_t rz = static_cast<int16_t>((static_cast<uint16_t>(buf[4]) << 8) | buf[5]);
      if (rx == 0 && ry == 0 && rz == 0) zeroFrames++;
      g_rawAccX = rx / 16384.0f;
      g_rawAccY = ry / 16384.0f;
      g_rawAccZ = rz / 16384.0f;
      mags[i] = sqrt(static_cast<double>(g_rawAccX) * g_rawAccX +
                     static_cast<double>(g_rawAccY) * g_rawAccY +
                     static_cast<double>(g_rawAccZ) * g_rawAccZ);
      delay(3);
    }

    if (ok && zeroFrames < static_cast<int>(kVibSamples)) {
      double meanMag = 0.0;
      for (size_t i = 0; i < kVibSamples; ++i) meanMag += mags[i];
      meanMag /= static_cast<double>(kVibSamples);

      if (meanMag > 0.25 && meanMag < 4.0) {
        double sumSq = 0.0;
        for (size_t i = 0; i < kVibSamples; ++i) {
          double dyn = mags[i] - meanMag;
          sumSq += (dyn * dyn);
        }
        g_vibrationRmsG = static_cast<float>(sqrt(sumSq / static_cast<double>(kVibSamples)));
      }
    } else if (!ok) {
      g_mpuReady = false;
    }
  }

  // 3. DS18B20 (D2) -> reject -127 C & 85 C reset error
  g_temperatureC = NAN;
  if (g_tempReady) {
    g_tempSensor.requestTemperaturesByAddress(g_tempAddr);
    float t = g_tempSensor.getTempC(g_tempAddr);
    if (t != DEVICE_DISCONNECTED_C && fabsf(t - 85.0f) > 0.05f && t >= -40.0f && t <= 125.0f) {
      g_temperatureC = t;
    }
  }
}

void renderOledPage() {
  if (!g_oledReady) return;
  g_display.clearDisplay();
  g_display.setTextSize(1);
  g_display.setTextColor(SSD1306_WHITE);

  if (g_oledPage == 0) {
    g_display.setCursor(0, 0);
    g_display.println("RETROGUARD READ-ONLY");
    g_display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

    g_display.setCursor(0, 14);
    g_display.print("V: ");
    if (!isnan(g_voltageV)) { g_display.print(g_voltageV, 2); g_display.println(" V"); }
    else g_display.println("ERR");

    g_display.setCursor(0, 26);
    g_display.print("I: ");
    if (!isnan(g_currentA)) { g_display.print(g_currentA * 1000.0f, 1); g_display.println(" mA"); }
    else g_display.println("ERR");

    g_display.setCursor(0, 38);
    g_display.print("T: ");
    if (!isnan(g_temperatureC)) { g_display.print(g_temperatureC, 1); g_display.println(" C"); }
    else g_display.println("ERROR");

    g_display.setCursor(0, 50);
    g_display.print("P: ");
    if (!isnan(g_powerW)) { g_display.print(g_powerW * 1000.0f, 1); g_display.println(" mW"); }
    else g_display.println("ERR");
  } else {
    g_display.setCursor(0, 0);
    g_display.println("VIBRATION & SAFETY");
    g_display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

    if (isnan(g_vibrationRmsG)) {
      g_display.setCursor(0, 20);
      g_display.println("MPU6050 ERROR");
      g_display.setCursor(0, 32);
      g_display.println("Check Wire1 (0x68)");
    } else {
      g_display.setCursor(0, 18);
      g_display.print("RMS Vib: ");
      g_display.print(g_vibrationRmsG, 4);
      g_display.println(" g");
      g_display.setCursor(0, 32);
      g_display.print("XYZ: ");
      g_display.print(g_rawAccX, 2);
      g_display.print(",");
      g_display.print(g_rawAccY, 2);
      g_display.print(",");
      g_display.println(g_rawAccZ, 2);
    }

    g_display.setCursor(0, 52);
    g_display.println("Relay Ctrl: DISABLED");
  }
  g_display.display();
}

void printJsonPreview() {
  bool allValid = !isnan(g_voltageV) && !isnan(g_currentA) && !isnan(g_temperatureC) && !isnan(g_vibrationRmsG);
  Serial.print("{\"device_id\":\"retroguard-hw-001\",\"source\":\"hardware\",");
  Serial.print("\"voltage\":");
  if (!isnan(g_voltageV)) Serial.print(g_voltageV, 3); else Serial.print("null");
  Serial.print(",\"current\":");
  if (!isnan(g_currentA)) Serial.print(g_currentA, 4); else Serial.print("null");
  Serial.print(",\"temperature\":");
  if (!isnan(g_temperatureC)) Serial.print(g_temperatureC, 2); else Serial.print("null");
  Serial.print(",\"vibration\":");
  if (!isnan(g_vibrationRmsG)) Serial.print(g_vibrationRmsG, 4); else Serial.print("null");
  Serial.print(",\"relay_status\":\"UNKNOWN\",\"data_quality\":\"");
  Serial.print(allValid ? "valid" : "partial");
  Serial.println("\"}");
}

} // namespace

void setup() {
  Serial.begin(115200);
  unsigned long waitStart = millis();
  while (!Serial && (millis() - waitStart) < 2500UL) delay(10);

  // Explicit safety: keep relay D5 high-Z (never activate relay/motor in diagnostics)
  pinMode(5, INPUT);

  Serial.println();
  Serial.println("============================================================");
  Serial.println("  RETROGUARD — Diagnostic 05: Combined Read-Only Monitor");
  Serial.println("  Relay D5: DISABLED (INPUT) | No Cloud POST Yet");
  Serial.println("============================================================");

  Wire.begin();
  Wire.setClock(100000UL);
  Wire1.begin();
  Wire1.setClock(100000UL);

  g_oledReady = g_display.begin(SSD1306_SWITCHCAPVCC, kOledAddr);
  g_inaReady = g_ina219.begin(&Wire);
  g_mpuReady = initMpuWire1();
  g_tempSensor.begin();
  g_tempReady = g_tempSensor.getAddress(g_tempAddr, 0);
  if (g_tempReady) {
    g_tempSensor.setResolution(g_tempAddr, 12);
    g_tempSensor.setWaitForConversion(true);
  }

  Serial.print("Status -> OLED="); Serial.print(g_oledReady ? "OK" : "ERR");
  Serial.print(" INA219="); Serial.print(g_inaReady ? "OK" : "ERR");
  Serial.print(" MPU6050="); Serial.print(g_mpuReady ? "OK" : "ERR");
  Serial.print(" DS18B20="); Serial.println(g_tempReady ? "OK" : "ERR");
}

void loop() {
  unsigned long now = millis();
  if ((now - g_lastReadMs) >= kSensorIntervalMs) {
    g_lastReadMs = now;
    acquireAllSensors();
    printJsonPreview();
  }
  if ((now - g_lastDisplayMs) >= kDisplayIntervalMs) {
    g_lastDisplayMs = now;
    g_oledPage = (g_oledPage + 1) % 2;
    renderOledPage();
  }
  delay(20);
}
