/*
 * ============================================================================
 * RETROGUARD — Integrated Hardware Monitoring & Cloud Telemetry Firmware
 * Board Target : Arduino UNO R4 WiFi (FQBN: arduino:renesas_uno:unor4wifi)
 * Institution  : The National Institute of Engineering (NIE), Mysuru
 * Tagline      : Monitor. Protect. Save.
 * ============================================================================
 *
 * MODE SELECT (Start at 0 for Local Read-Only Verification!):
 *   0 = Local Read-Only Diagnostic Mode (Sensors + OLED + Wi-Fi/Health ping,
 *       NO POST /api/v1/telemetry until sensors are confirmed healthy).
 *   1 = Authenticated Cloud Telemetry Mode (POST /api/v1/telemetry over HTTPS
 *       with X-Device-Key, device_id="retroguard-hw-001", source="hardware").
 */
#define RETROGUARD_CLOUD_TELEMETRY_ENABLED 1

// Mandatory dual safety lock: BOTH flags must stay 0 until instructor signs off
// on electrical safety (10k pull-up on D5, flyback diode, NO+COM, I_stall).
#define RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED 0
#define RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF 0
static_assert(RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 0 &&
              RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF == 0,
              "Physical relay actuation must remain disabled until instructor safety verification.");

// Phase 9G dry-run command acknowledgement (non-actuating: D5 remains INPUT).
#define RETROGUARD_DRY_RUN_COMMAND_ENABLED 1
// Set to 1 only if a physical switched-node feedback wire is fitted & verified.
#define RETROGUARD_HAS_PHYSICAL_FEEDBACK_PIN 0

#include <Wire.h>
#include <Adafruit_INA219.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <WiFiS3.h>
#include <WiFiSSLClient.h>
#include <RTC.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#if defined(__has_include)
  #if __has_include("arduino_secrets.h")
    #include "arduino_secrets.h"
    #define RETROGUARD_PLACEHOLDER_SECRETS 0
  #else
    #include "arduino_secrets.example.h"
    #define RETROGUARD_PLACEHOLDER_SECRETS 1
  #endif
#else
  #include "arduino_secrets.h"
  #define RETROGUARD_PLACEHOLDER_SECRETS 0
#endif

// ============================================================================
//  HARDWARE PIN & BUS CONFIGURATION (Derived from hardware_reference)
// ============================================================================
#define RELAY_PIN        5      // Assigned D5 (active LOW in bench wiring) — KEPT DISABLED (INPUT)
#define RELAY_ON_LEVEL   LOW
#define RELAY_OFF_LEVEL  HIGH
#define TEMP_PIN         2      // DS18B20 OneWire pin D2

#define INA_PRIMARY_ADDR 0x40   // INA219 on Wire (A4/A5)
#define OLED_WIDTH       128
#define OLED_HEIGHT      64
#define OLED_RESET       -1
#define OLED_ADDRESS     0x3C   // SSD1306 on Wire (A4/A5)

#define MPU_ADDR         0x68   // MPU6050 on Wire1 (Qwiic)
#define MPU_I2C          Wire1

// ============================================================================
//  CLOUD ENDPOINT & TIMING CONFIGURATION
// ============================================================================
constexpr char kBackendHost[] = "retroguard-backend.onrender.com";
constexpr uint16_t kBackendPort = 443;
constexpr char kHealthPath[] = "/api/v1/health";
constexpr char kTelemetryPath[] = "/api/v1/telemetry";
constexpr char kRelayAckPath[] = "/api/v1/devices/retroguard-hw-001/relay/ack";
constexpr char kDeviceId[] = "retroguard-hw-001";
constexpr char kDataSource[] = "hardware";

constexpr unsigned long kSensorIntervalMs = 1000UL;
constexpr unsigned long kOledIntervalMs = 2500UL;
constexpr unsigned long kCloudTxIntervalMs = 2000UL;
constexpr unsigned long kWifiRetryMinMs = 5000UL;
constexpr unsigned long kWifiRetryMaxMs = 30000UL;
constexpr unsigned long kHealthWakeTimeoutMs = 65000UL;
constexpr unsigned long kTelemetryTimeoutMs = 15000UL;
constexpr unsigned long kMotorInrushBlankMs = 600UL;
constexpr unsigned long kNetworkWatchdogOffMs = 60000UL;
constexpr float kLocalOvercurrentTripA = 0.35f;
constexpr float kLocalOvertempTripC = 45.0f;
constexpr uint8_t kMaxTxRetries = 3;
constexpr size_t kVibSamples = 24;

// ============================================================================
//  PERIPHERAL OBJECTS & RUNTIME STATE
// ============================================================================
Adafruit_SSD1306 display(OLED_WIDTH, OLED_HEIGHT, &Wire, OLED_RESET);
Adafruit_INA219* g_ina219 = nullptr;
OneWire g_oneWire(TEMP_PIN);
DallasTemperature g_tempSensor(&g_oneWire);
DeviceAddress g_tempAddr;
WiFiSSLClient g_sslClient;

// Individual sensor availability flags
bool g_oledReady = false;
bool g_inaReady = false;
uint8_t g_inaAddr = 0;
bool g_mpuReady = false;
TwoWire* g_mpuBus = &MPU_I2C;
uint8_t g_mpuAddr = MPU_ADDR;
bool g_tempReady = false;

// Latest validated readings (NAN marks unavailable / failed channels)
float g_voltageV = NAN;
float g_shuntMv = NAN;
float g_currentMa = NAN;
float g_powerMw = NAN;
float g_currentA = NAN;
float g_powerW = NAN;

float g_rawAccX = NAN, g_rawAccY = NAN, g_rawAccZ = NAN;
float g_vibrationRmsG = NAN;
float g_temperatureC = NAN;

// Connectivity, time & retry state
bool g_wifiModuleOk = false;
bool g_wifiWasConnected = false;
unsigned long g_wifiBackoffMs = kWifiRetryMinMs;
unsigned long g_lastWifiAttemptMs = 0;
bool g_rtcSynced = false;
unsigned long g_lastTimeSyncMs = 0;
unsigned long g_lastTimeProbeMs = 0;
bool g_cloudHealthChecked = false;
int g_lastCloudHttp = 0;
unsigned long g_sampleSeq = 1;

bool g_hasPendingFrame = false;
char g_pendingSampleId[48] = {0};
String g_pendingJson = "";
uint8_t g_pendingRetries = 0;
unsigned long g_nextRetryMs = 0;

char g_lastHandledCmdId[48] = {0};
char g_lastDryRunState[8] = "NONE";

bool g_physicalRelayEngaged = false;
bool g_localSafetyTrip = false;
unsigned long g_physicalOnAtMs = 0;
unsigned long g_lastCloudOkMs = 0;
uint8_t g_overcurrentConsecCount = 0;

unsigned long g_lastReadMs = 0;
unsigned long g_lastOledMs = 0;
unsigned long g_lastCloudTxMs = 0;
int g_oledPage = 0;

// ============================================================================
//  CREDENTIAL & I2C HELPERS
// ============================================================================
bool hasWifiSecrets() {
  return RETROGUARD_PLACEHOLDER_SECRETS == 0 &&
         strlen(SECRET_WIFI_SSID) > 0 &&
         strcmp(SECRET_WIFI_SSID, "YOUR_WIFI_SSID") != 0;
}

bool hasDeviceIngestKey() {
  return hasWifiSecrets() &&
         strlen(SECRET_DEVICE_INGEST_KEY) >= 8 &&
         strcmp(SECRET_DEVICE_INGEST_KEY, "PASTE_PRODUCTION_DEVICE_INGEST_KEY_HERE") != 0;
}

bool i2cPing(TwoWire& bus, uint8_t addr) {
  bus.beginTransmission(addr);
  return bus.endTransmission() == 0;
}

void printBusScan(TwoWire& bus, const char* busName) {
  Serial.print("[I2C] Scan ");
  Serial.print(busName);
  Serial.print(": ");
  int count = 0;
  for (uint8_t addr = 0x08; addr <= 0x77; ++addr) {
    if (i2cPing(bus, addr)) {
      Serial.print("0x");
      if (addr < 0x10) Serial.print("0");
      Serial.print(addr, HEX);
      Serial.print(" ");
      count++;
    }
  }
  if (count == 0) Serial.print("(none)");
  Serial.println();
}

// ============================================================================
//  SENSOR INITIALIZATION & RECOVERY
// ============================================================================
bool initOLED() {
  if (!i2cPing(Wire, OLED_ADDRESS)) {
    Serial.println("[OLED] NOT detected at 0x3C on Wire.");
    return false;
  }
  bool ok = display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS);
  if (ok) {
    Serial.println("[OLED] SSD1306 Ready on Wire (0x3C, 128x64).");
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(0, 16);
    display.println("RETROGUARD HARDWARE");
    display.setCursor(0, 32);
    display.println(RETROGUARD_CLOUD_TELEMETRY_ENABLED ? "Mode: Cloud Telemetry" : "Mode: Local Read-Only");
    display.display();
  } else {
    Serial.println("[OLED] display.begin() failed.");
  }
  return ok;
}

bool initINA219() {
  const uint8_t candidates[] = {0x40, 0x41, 0x44, 0x45};
  uint8_t found = 0;
  for (uint8_t addr : candidates) {
    if (i2cPing(Wire, addr)) {
      found = addr;
      break;
    }
  }
  if (found == 0) {
    Serial.println("[INA219] ERROR: No ACK on Wire (checked 0x40, 0x41, 0x44, 0x45). Check sensor VCC & SDA/SCL.");
    return false;
  }

  if (g_ina219 == nullptr || g_inaAddr != found) {
    if (g_ina219 != nullptr) delete g_ina219;
    g_ina219 = new Adafruit_INA219(found);
    g_inaAddr = found;
  }

  if (g_ina219->begin(&Wire)) {
    Serial.print("[INA219] Connected on Wire addr=0x");
    Serial.println(g_inaAddr, HEX);
    return true;
  }
  Serial.println("[INA219] ERROR: ACKed on I2C but begin() failed.");
  return false;
}

bool mpuWriteReg(TwoWire& bus, uint8_t addr, uint8_t reg, uint8_t val) {
  bus.beginTransmission(addr);
  bus.write(reg);
  bus.write(val);
  return bus.endTransmission(true) == 0;
}

bool mpuReadRegs(TwoWire& bus, uint8_t addr, uint8_t startReg, uint8_t* outBuf, size_t count) {
  bus.beginTransmission(addr);
  bus.write(startReg);
  // Explicit stop=true prevents repeated-start lockups on RA4M1 Wire1
  if (bus.endTransmission(true) != 0) return false;
  if (bus.requestFrom(addr, count, true) < count) {
    while (bus.available()) (void)bus.read();
    return false;
  }
  for (size_t i = 0; i < count; ++i) {
    outBuf[i] = static_cast<uint8_t>(bus.read());
  }
  return true;
}

bool initMPU6050() {
  // Primary: Wire1 (Qwiic) at 0x68 per hardware_reference; fallback scan handles 0x69 or Wire
  if (i2cPing(MPU_I2C, MPU_ADDR)) {
    g_mpuBus = &MPU_I2C;
    g_mpuAddr = MPU_ADDR;
  } else if (i2cPing(MPU_I2C, 0x69)) {
    g_mpuBus = &MPU_I2C;
    g_mpuAddr = 0x69;
  } else if (i2cPing(Wire, MPU_ADDR)) {
    g_mpuBus = &Wire;
    g_mpuAddr = MPU_ADDR;
    Serial.println("[MPU6050] NOTICE: Detected on Wire (A4/A5) rather than Wire1 (Qwiic).");
  } else {
    Serial.println("[MPU6050] ERROR: Not detected on Wire1 (0x68/0x69) or Wire (0x68).");
    return false;
  }

  uint8_t whoAmI = 0;
  (void)mpuReadRegs(*g_mpuBus, g_mpuAddr, 0x75, &whoAmI, 1);
  Serial.print("[MPU6050] Found addr=0x");
  Serial.print(g_mpuAddr, HEX);
  Serial.print(" WHO_AM_I=0x");
  Serial.println(whoAmI, HEX);

  (void)mpuWriteReg(*g_mpuBus, g_mpuAddr, 0x6B, 0x80); // Reset
  delay(80);
  if (!mpuWriteReg(*g_mpuBus, g_mpuAddr, 0x6B, 0x01)) { // Wake with PLL
    Serial.println("[MPU6050] ERROR: Wake-up write failed.");
    return false;
  }
  delay(40);
  (void)mpuWriteReg(*g_mpuBus, g_mpuAddr, 0x1A, 0x03); // 44 Hz DLPF
  (void)mpuWriteReg(*g_mpuBus, g_mpuAddr, 0x1C, 0x00); // +/- 2g

  uint8_t pwr = 0xFF;
  if (!mpuReadRegs(*g_mpuBus, g_mpuAddr, 0x6B, &pwr, 1) || (pwr & 0x40) != 0) {
    Serial.println("[MPU6050] ERROR: Sleep bit remained set after wake.");
    return false;
  }
  Serial.println("[MPU6050] Ready (awake, +/-2g).");
  return true;
}

bool initDS18B20() {
  g_tempSensor.begin();
  int count = g_tempSensor.getDeviceCount();
  if (count > 0 && g_tempSensor.getAddress(g_tempAddr, 0)) {
    g_tempSensor.setResolution(g_tempAddr, 12);
    g_tempSensor.setWaitForConversion(true);
    Serial.print("[DS18B20] Detected ");
    Serial.print(count);
    Serial.println(" probe(s) on D2.");
    return true;
  }
  Serial.println("[DS18B20] ERROR: Not detected on D2 (check 4.7k pull-up and probe wiring).");
  return false;
}

// ============================================================================
//  SENSOR ACQUISITION (VALIDATED UNITS + ERROR FILTERING)
// ============================================================================
void readINA219() {
  g_voltageV = g_shuntMv = g_currentMa = g_powerMw = g_currentA = g_powerW = NAN;

  if (!g_inaReady) {
    g_inaReady = initINA219();
    if (!g_inaReady) return;
  }

  // Confirm live ACK so unplugged bus never returns quiet stale values
  if (!i2cPing(Wire, g_inaAddr)) {
    Serial.println("[INA219] ERROR: Lost I2C ACK.");
    g_inaReady = false;
    return;
  }

  float v = g_ina219->getBusVoltage_V();
  bool busOk = g_ina219->success();
  float shunt = g_ina219->getShuntVoltage_mV();
  bool shuntOk = g_ina219->success();
  float ma = g_ina219->getCurrent_mA();
  bool curOk = g_ina219->success();
  float mw = g_ina219->getPower_mW();
  bool pwrOk = g_ina219->success();

  if (!busOk || !shuntOk || !curOk || !pwrOk) {
    Serial.print("[INA219] ERROR: I2C register read failed (busOk=");
    Serial.print(busOk);
    Serial.print(" shuntOk=");
    Serial.print(shuntOk);
    Serial.print(" curOk=");
    Serial.print(curOk);
    Serial.print(" pwrOk=");
    Serial.print(pwrOk);
    Serial.println(").");
    g_inaReady = false;
    return;
  }

  // INA219 default 32V/2A calibration has 0.10 mA/LSB: near-zero idle noise
  // occasionally jitters slightly negative (-0.10 to -0.50 mA). Clamp that ADC
  // zero-offset deadband cleanly while flagging genuine negative wiring faults.
  float a = ma / 1000.0f;
  float w = mw / 1000.0f;
  float cleanMa = ma;
  float cleanMw = mw;
  if (fabsf(ma) <= 0.50f) {
    if (ma < -0.01f) {
      Serial.print("[INA219] NOTE: Near-zero ADC offset (raw ");
      Serial.print(ma, 2);
      Serial.println(" mA, within +/-0.50 mA deadband) clamped to 0.00 A.");
    }
    a = 0.0f;
    w = 0.0f;
    cleanMa = 0.0f;
    cleanMw = 0.0f;
  }

  if (isnan(v) || isnan(a) || v < 0.0f || v > 32.0f || a < 0.0f || a > 100.0f) {
    Serial.print("[INA219] INVALID reading -> ");
    if (a < -0.0005f) {
      Serial.print("REVERSE_CURRENT (Check VIN+/VIN- polarity) | ");
    } else if (v < 0.0f || v > 32.0f) {
      Serial.print("OUT_OF_32V_RANGE | ");
    }
    Serial.print("V="); Serial.print(v, 3);
    Serial.print(" V, Shunt="); Serial.print(shunt, 3);
    Serial.print(" mV, RawI="); Serial.print(ma, 3);
    Serial.print(" mA, RawP="); Serial.print(mw, 3);
    Serial.println(" mW");
    return;
  }

  g_voltageV = v;
  g_shuntMv = shunt;
  g_currentMa = cleanMa;
  g_powerMw = cleanMw;
  g_currentA = a;
  g_powerW = w;
}

void readMPU6050() {
  g_rawAccX = g_rawAccY = g_rawAccZ = g_vibrationRmsG = NAN;

  if (!g_mpuReady) {
    g_mpuReady = initMPU6050();
    if (!g_mpuReady) return;
  }

  double mags[kVibSamples];
  int allZeroCount = 0;

  for (size_t i = 0; i < kVibSamples; ++i) {
    uint8_t buf[6] = {0};
    if (!mpuReadRegs(*g_mpuBus, g_mpuAddr, 0x3B, buf, 6)) {
      Serial.println("[MPU6050] ERROR: I2C register read failed.");
      g_mpuReady = false;
      return;
    }

    int16_t rx = static_cast<int16_t>((static_cast<uint16_t>(buf[0]) << 8) | buf[1]);
    int16_t ry = static_cast<int16_t>((static_cast<uint16_t>(buf[2]) << 8) | buf[3]);
    int16_t rz = static_cast<int16_t>((static_cast<uint16_t>(buf[4]) << 8) | buf[5]);

    if (rx == 0 && ry == 0 && rz == 0) {
      allZeroCount++;
    }

    g_rawAccX = rx / 16384.0f;
    g_rawAccY = ry / 16384.0f;
    g_rawAccZ = rz / 16384.0f;
    mags[i] = sqrt(static_cast<double>(g_rawAccX) * g_rawAccX +
                   static_cast<double>(g_rawAccY) * g_rawAccY +
                   static_cast<double>(g_rawAccZ) * g_rawAccZ);
    delay(3);
  }

  double meanMag = 0.0;
  for (size_t i = 0; i < kVibSamples; ++i) meanMag += mags[i];
  meanMag /= static_cast<double>(kVibSamples);

  // Guard against stuck 0.000/0.000/0.000 registers (gravity ~1 g must exist)
  if (allZeroCount >= static_cast<int>(kVibSamples) || meanMag < 0.25 || meanMag > 4.0) {
    Serial.println("[MPU6050] INVALID: Stuck all-zero or uninitialized accelerometer registers (omitted as null).");
    g_rawAccX = g_rawAccY = g_rawAccZ = g_vibrationRmsG = NAN;
    g_mpuReady = false;
    return;
  }

  double sumSqDyn = 0.0;
  for (size_t i = 0; i < kVibSamples; ++i) {
    double dyn = mags[i] - meanMag; // Static ~1 g gravity removed
    sumSqDyn += (dyn * dyn);
  }
  float rms = static_cast<float>(sqrt(sumSqDyn / static_cast<double>(kVibSamples)));
  if (!isnan(rms) && rms >= 0.0f && rms <= 20.0f) {
    g_vibrationRmsG = rms;
  }
}

void readDS18B20() {
  g_temperatureC = NAN;

  if (!g_tempReady) {
    g_tempReady = initDS18B20();
    if (!g_tempReady) return;
  }

  for (int attempt = 1; attempt <= 2; ++attempt) {
    g_tempSensor.requestTemperaturesByAddress(g_tempAddr);
    float t = g_tempSensor.getTempC(g_tempAddr);
    if (t != DEVICE_DISCONNECTED_C && fabsf(t - 85.0f) > 0.05f && t >= -40.0f && t <= 125.0f) {
      g_temperatureC = t;
      return;
    }
    delay(40);
  }

  Serial.println("[DS18B20] ERROR: -127/85C/invalid reading filtered out (reporting null).");
  g_tempReady = false;
}

// ============================================================================
//  OLED DISPLAY (2500 ms PAGE SWITCHING, NO FALSE 0.000g OR MOTOR ON)
// ============================================================================
void displayPageOne() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);

  display.setCursor(0, 0);
  display.println(RETROGUARD_CLOUD_TELEMETRY_ENABLED ? "RETROGUARD [CLOUD]" : "RETROGUARD [LOCAL]");
  display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  display.setCursor(0, 14);
  display.print("Voltage: ");
  if (!isnan(g_voltageV)) { display.print(g_voltageV, 2); display.println(" V"); }
  else display.println("ERROR");

  display.setCursor(0, 25);
  display.print("Current: ");
  if (!isnan(g_currentMa)) { display.print(g_currentMa, 2); display.println(" mA"); }
  else display.println("ERROR");

  display.setCursor(0, 36);
  display.print("Temp   : ");
  if (!isnan(g_temperatureC)) { display.print(g_temperatureC, 1); display.println(" C"); }
  else display.println("ERROR");

  display.setCursor(0, 47);
  display.print("Power  : ");
  if (!isnan(g_powerMw)) { display.print(g_powerMw, 1); display.println(" mW"); }
  else display.println("ERROR");

  display.setCursor(0, 57);
  if (WiFi.status() == WL_CONNECTED) {
    display.print("WiFi OK");
    if (RETROGUARD_CLOUD_TELEMETRY_ENABLED && g_lastCloudHttp > 0) {
      display.print(" HTTP:");
      display.print(g_lastCloudHttp);
    }
  } else {
    display.print("Relay Ctrl: DISABLED");
  }
  display.display();
}

void displayPageTwo() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);

  display.setCursor(0, 0);
  display.println("VIBRATION MONITOR");
  display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  if (isnan(g_vibrationRmsG)) {
    display.setCursor(0, 20);
    display.println("MPU6050 ERROR");
    display.setCursor(0, 33);
    display.println("Check Wire1 (0x68)");
  } else {
    display.setCursor(0, 16);
    display.print("Dyn RMS: ");
    display.print(g_vibrationRmsG, 4);
    display.println(" g");
    display.setCursor(0, 27);
    display.print("X: "); display.print(g_rawAccX, 3); display.println(" g");
    display.setCursor(0, 37);
    display.print("Y: "); display.print(g_rawAccY, 3); display.println(" g");
    display.setCursor(0, 47);
    display.print("Z: "); display.print(g_rawAccZ, 3); display.println(" g");
  }

  display.setCursor(0, 57);
  display.print("Relay: READ-ONLY OFF");
  display.display();
}

void updateOLED() {
  if (!g_oledReady) return;
  if (g_oledPage == 0) {
    displayPageOne();
    g_oledPage = 1;
  } else {
    displayPageTwo();
    g_oledPage = 0;
  }
}

// ============================================================================
//  WI-FI, RTC SYNC & TLS HTTPS TRANSPORT (PRESERVES VERIFICATION)
// ============================================================================
bool maintainWifi() {
  if (!g_wifiModuleOk || !hasWifiSecrets()) return false;

  if (WiFi.status() == WL_CONNECTED && WiFi.localIP() != IPAddress(0, 0, 0, 0)) {
    if (!g_wifiWasConnected) {
      g_wifiWasConnected = true;
      g_wifiBackoffMs = kWifiRetryMinMs;
      Serial.print("[WIFI] Connected | IP=");
      Serial.print(WiFi.localIP());
      Serial.print(" | RSSI=");
      Serial.print(WiFi.RSSI());
      Serial.println(" dBm");
    }
    return true;
  }

  if (g_wifiWasConnected) {
    g_wifiWasConnected = false;
    Serial.println("[WIFI] Disconnected; bounded auto-reconnect active...");
  }

  unsigned long now = millis();
  if (g_lastWifiAttemptMs != 0 && (now - g_lastWifiAttemptMs) < g_wifiBackoffMs) {
    return false;
  }
  g_lastWifiAttemptMs = now;

  Serial.print("[WIFI] Connecting to SSID '");
  Serial.print(SECRET_WIFI_SSID);
  Serial.println("' (password hidden)...");

  if (WiFi.begin(SECRET_WIFI_SSID, SECRET_WIFI_PASS) == WL_CONNECTED &&
      WiFi.localIP() != IPAddress(0, 0, 0, 0)) {
    g_wifiWasConnected = true;
    g_wifiBackoffMs = kWifiRetryMinMs;
    Serial.print("[WIFI] Connected | IP=");
    Serial.println(WiFi.localIP());
    return true;
  }

  g_wifiBackoffMs = min(g_wifiBackoffMs * 2UL, kWifiRetryMaxMs);
  Serial.print("[WIFI] Retry in ");
  Serial.print(g_wifiBackoffMs / 1000UL);
  Serial.println(" s.");
  return false;
}

bool syncUtcClockIfNeeded(bool forceProbe = false) {
  unsigned long now = millis();
  if (g_rtcSynced && (now - g_lastTimeSyncMs) < 21600000UL) {
    return true;
  }
  if (WiFi.status() != WL_CONNECTED) return g_rtcSynced;

  if (!forceProbe && g_lastTimeProbeMs != 0 && (now - g_lastTimeProbeMs) < 1000UL) {
    return g_rtcSynced;
  }
  g_lastTimeProbeMs = now;

  unsigned long epoch = WiFi.getTime();
  if (epoch >= 1704067200UL) { // >= 2024-01-01 UTC
    RTCTime t(static_cast<time_t>(epoch));
    RTC.setTime(t);
    if (t.getYear() >= 2024) {
      g_rtcSynced = true;
      g_lastTimeSyncMs = now;
      Serial.print("[TIME] RTC synced via WiFi.getTime(): ");
      Serial.print(t.toString());
      Serial.println("Z");
      return true;
    }
  }
  return g_rtcSynced;
}

int parseHttpCode(const String& statusLine) {
  int sp1 = statusLine.indexOf(' ');
  if (sp1 < 0) return -1;
  int sp2 = statusLine.indexOf(' ', sp1 + 1);
  String code = (sp2 > sp1) ? statusLine.substring(sp1 + 1, sp2) : statusLine.substring(sp1 + 1);
  code.trim();
  return code.toInt();
}

int readHttpResponse(unsigned long timeoutMs, String& outBody, size_t maxKeepBytes = 640) {
  unsigned long start = millis();
  while (g_sslClient.connected() && !g_sslClient.available()) {
    if ((millis() - start) > timeoutMs) {
      return -2; // timeout
    }
    delay(20);
  }
  if (!g_sslClient.available()) return -3;

  String statusLine = g_sslClient.readStringUntil('\n');
  statusLine.trim();
  int httpCode = parseHttpCode(statusLine);

  bool isChunked = false;
  while (g_sslClient.connected() || g_sslClient.available()) {
    if (!g_sslClient.available()) {
      if ((millis() - start) > timeoutMs) break;
      delay(10);
      continue;
    }
    String hdr = g_sslClient.readStringUntil('\n');
    String low = hdr;
    low.toLowerCase();
    if (low.indexOf("transfer-encoding:") >= 0 && low.indexOf("chunked") >= 0) {
      isChunked = true;
    }
    if (hdr == "\r" || hdr.length() == 0) break;
  }

  outBody = "";
  unsigned long bodyStart = millis();
  if (isChunked) {
    while ((g_sslClient.connected() || g_sslClient.available()) && (millis() - bodyStart) < 5000UL) {
      if (!g_sslClient.available()) {
        delay(5);
        continue;
      }
      String sizeLine = g_sslClient.readStringUntil('\n');
      sizeLine.trim();
      long chunkLen = strtol(sizeLine.c_str(), nullptr, 16);
      if (chunkLen <= 0) break;
      long remaining = chunkLen;
      while (remaining > 0 && (millis() - bodyStart) < 5000UL) {
        if (g_sslClient.available()) {
          char c = static_cast<char>(g_sslClient.read());
          if (outBody.length() < maxKeepBytes) outBody += c;
          remaining--;
        } else {
          delay(2);
        }
      }
      (void)g_sslClient.readStringUntil('\n'); // trailing CRLF after chunk
    }
  } else {
    while ((g_sslClient.connected() || g_sslClient.available()) && (millis() - bodyStart) < 4000UL) {
      while (g_sslClient.available()) {
        char c = static_cast<char>(g_sslClient.read());
        if (outBody.length() < maxKeepBytes) outBody += c;
      }
      if (!g_sslClient.connected() && !g_sslClient.available()) break;
      delay(5);
    }
  }
  return httpCode;
}

int sendHttpsGetHealth() {
  for (int attempt = 1; attempt <= 2; ++attempt) {
    g_sslClient.stop();
    if (!g_sslClient.connect(kBackendHost, kBackendPort)) {
      Serial.println("[HTTPS] TLS connect failed on health wake.");
      g_sslClient.stop();
      if (attempt == 1) { delay(1500); continue; }
      return -1;
    }
    g_sslClient.print("GET ");
    g_sslClient.print(kHealthPath);
    g_sslClient.println(" HTTP/1.1");
    g_sslClient.print("Host: ");
    g_sslClient.println(kBackendHost);
    g_sslClient.println("Connection: close");
    g_sslClient.println();

    String body;
    int code = readHttpResponse(kHealthWakeTimeoutMs, body);
    g_sslClient.stop();
    Serial.print("[HTTPS] Health ping attempt ");
    Serial.print(attempt);
    Serial.print(" -> HTTP ");
    Serial.print(code);
    Serial.print(" | ");
    Serial.println(body);
    if (code == 200) return 200;
    if (attempt == 1) delay(1500);
  }
  return -1;
}

int sendHttpsTelemetry(const String& jsonBody, String& outResp) {
  g_sslClient.stop();
  if (!g_sslClient.connect(kBackendHost, kBackendPort)) {
    g_sslClient.stop();
    return -1;
  }

  g_sslClient.print("POST ");
  g_sslClient.print(kTelemetryPath);
  g_sslClient.println(" HTTP/1.1");
  g_sslClient.print("Host: ");
  g_sslClient.println(kBackendHost);
  g_sslClient.println("Content-Type: application/json");
  g_sslClient.print("X-Device-Key: ");
  g_sslClient.println(SECRET_DEVICE_INGEST_KEY);
  g_sslClient.println("User-Agent: RetroGuard-UNO-R4-WiFi/1.0");
  g_sslClient.println("Connection: close");
  g_sslClient.print("Content-Length: ");
  g_sslClient.println(jsonBody.length());
  g_sslClient.println();
  g_sslClient.print(jsonBody);

  int code = readHttpResponse(kTelemetryTimeoutMs, outResp, 4096);
  g_sslClient.stop();
  return code;
}

bool extractJsonStringField(const String& json, int startFrom, const char* key, char* out, size_t outSize) {
  if (outSize == 0) return false;
  out[0] = '\0';
  String pat = "\"";
  pat += key;
  pat += "\":";
  int idx = json.indexOf(pat, startFrom);
  if (idx < 0) return false;
  int p = idx + pat.length();
  while (p < static_cast<int>(json.length()) && (json[p] == ' ' || json[p] == '\t')) p++;
  if (p >= static_cast<int>(json.length()) || json[p] != '"') return false;
  int valStart = p + 1;
  int valEnd = json.indexOf('"', valStart);
  if (valEnd <= valStart) return false;
  String val = json.substring(valStart, valEnd);
  if (val.length() >= outSize) return false;
  strncpy(out, val.c_str(), outSize - 1);
  out[outSize - 1] = '\0';
  return true;
}

long extractJsonLongField(const String& json, int startFrom, const char* key, long fallbackVal) {
  String pat = "\"";
  pat += key;
  pat += "\":";
  int idx = json.indexOf(pat, startFrom);
  if (idx < 0) return fallbackVal;
  int p = idx + pat.length();
  while (p < static_cast<int>(json.length()) && (json[p] == ' ' || json[p] == '\t')) p++;
  if (p >= static_cast<int>(json.length())) return fallbackVal;
  return strtol(json.c_str() + p, nullptr, 10);
}

int sendHttpsDryRunAck(const char* commandId, const char* requestedState, bool physicalActuated = false, const char* customStatus = "acknowledged", const char* customNote = nullptr) {
  String ackJson = "{";
  ackJson += "\"command_id\":\""; ackJson += commandId; ackJson += "\",";
  ackJson += "\"status\":\""; ackJson += customStatus; ackJson += "\",";
  ackJson += "\"dry_run\":"; ackJson += (physicalActuated ? "false" : "true"); ackJson += ",";
  ackJson += "\"physical_actuation\":"; ackJson += (physicalActuated ? "true" : "false"); ackJson += ",";
  ackJson += "\"physical_relay_state\":\"UNKNOWN\",";
  ackJson += "\"note\":\"";
  if (customNote != nullptr) {
    ackJson += customNote;
  } else {
    ackJson += (physicalActuated
                    ? "Physical GPIO command applied (requested "
                    : "Dry-run ACK by UNO R4 WiFi (requested ");
    ackJson += requestedState;
    ackJson += physicalActuated ? "); contact sense UNKNOWN." : "); D5 physical actuation disabled.";
  }
  ackJson += "\"}";

  g_sslClient.stop();
  if (!g_sslClient.connect(kBackendHost, kBackendPort)) {
    g_sslClient.stop();
    return -1;
  }

  g_sslClient.print("POST ");
  g_sslClient.print(kRelayAckPath);
  g_sslClient.println(" HTTP/1.1");
  g_sslClient.print("Host: ");
  g_sslClient.println(kBackendHost);
  g_sslClient.println("Content-Type: application/json");
  g_sslClient.print("X-Device-Key: ");
  g_sslClient.println(SECRET_DEVICE_INGEST_KEY);
  g_sslClient.println("User-Agent: RetroGuard-UNO-R4-WiFi/1.0");
  g_sslClient.println("Connection: close");
  g_sslClient.print("Content-Length: ");
  g_sslClient.println(ackJson.length());
  g_sslClient.println();
  g_sslClient.print(ackJson);

  String ackResp;
  int code = readHttpResponse(kTelemetryTimeoutMs, ackResp, 512);
  g_sslClient.stop();
  return code;
}

void initRelaySafeOff() {
#if (RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 1) && (RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF == 1)
  // Pre-load OFF level before setting OUTPUT to prevent active-LOW boot click.
  digitalWrite(RELAY_PIN, RELAY_OFF_LEVEL);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF_LEVEL);
#else
  pinMode(RELAY_PIN, INPUT);
#endif
  g_physicalRelayEngaged = false;
}

bool setPhysicalRelaySafe(bool turnOn, const char* reason) {
#if (RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 1) && (RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF == 1)
  if (!turnOn) {
    digitalWrite(RELAY_PIN, RELAY_OFF_LEVEL);
    g_physicalRelayEngaged = false;
    g_overcurrentConsecCount = 0;
    Serial.print("[RELAY] Physical OFF: ");
    Serial.println(reason);
    return true;
  }
  if (g_localSafetyTrip) {
    digitalWrite(RELAY_PIN, RELAY_OFF_LEVEL);
    g_physicalRelayEngaged = false;
    Serial.println("[RELAY] Refused ON: LOCAL_SAFETY_TRIP latched (send OFF first to clear).");
    return false;
  }
  digitalWrite(RELAY_PIN, RELAY_ON_LEVEL);
  g_physicalRelayEngaged = true;
  g_physicalOnAtMs = millis();
  g_overcurrentConsecCount = 0;
  Serial.print("[RELAY] Physical ON: ");
  Serial.println(reason);
  return true;
#else
  (void)turnOn;
  (void)reason;
  pinMode(RELAY_PIN, INPUT);
  g_physicalRelayEngaged = false;
  return false;
#endif
}

void enforceLocalSafetyAndWatchdog(unsigned long nowMs) {
#if (RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 1) && (RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF == 1)
  if (!g_physicalRelayEngaged) return;

  // 1. Local sustained overcurrent cutoff (after startup inrush blanking)
  if ((nowMs - g_physicalOnAtMs) >= kMotorInrushBlankMs && !isnan(g_currentA)) {
    if (g_currentA > kLocalOvercurrentTripA) {
      g_overcurrentConsecCount++;
      if (g_overcurrentConsecCount >= 2) {
        g_localSafetyTrip = true;
        setPhysicalRelaySafe(false, "LOCAL OVERCURRENT CUTOFF");
        return;
      }
    } else {
      g_overcurrentConsecCount = 0;
    }
  }

  // 2. Local overtemperature cutoff (cloud-independent)
  if (!isnan(g_temperatureC) && g_temperatureC > kLocalOvertempTripC) {
    g_localSafetyTrip = true;
    setPhysicalRelaySafe(false, "LOCAL OVERTEMPERATURE CUTOFF");
    return;
  }

  // 3. Network-loss watchdog: force fail-safe OFF if cloud unreachable > 60s
  if (g_lastCloudOkMs > 0 && (nowMs - g_lastCloudOkMs) > kNetworkWatchdogOffMs) {
    g_localSafetyTrip = true;
    setPhysicalRelaySafe(false, "NETWORK WATCHDOG FAIL-SAFE OFF");
  }
#else
  (void)nowMs;
#endif
}

void processPendingDryRunCommand(const String& telemetryResp) {
#if RETROGUARD_DRY_RUN_COMMAND_ENABLED == 1
  int marker = telemetryResp.indexOf("\"pending_command\":{");
  if (marker < 0) marker = telemetryResp.indexOf("\"pending_command\": {");
  if (marker < 0) return;

  char cmdId[48] = {0};
  char desired[8] = {0};
  char mode[16] = {0};
  if (!extractJsonStringField(telemetryResp, marker, "command_id", cmdId, sizeof(cmdId))) return;
  if (!extractJsonStringField(telemetryResp, marker, "requested_state", desired, sizeof(desired))) return;
  if (!extractJsonStringField(telemetryResp, marker, "command_mode", mode, sizeof(mode))) return;

  long expiresIn = extractJsonLongField(telemetryResp, marker, "expires_in_seconds", 1);
  if (expiresIn <= 0) {
    Serial.print("[CMD] Ignoring expired command ");
    Serial.println(cmdId);
    return;
  }

  if (strcmp(cmdId, g_lastHandledCmdId) == 0) {
    return; // Prevent duplicate ACK on repeated delivery
  }

  if (strcmp(mode, "physical") == 0) {
#if (RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED == 1) && (RETROGUARD_INSTRUCTOR_SAFETY_SIGNED_OFF == 1)
    bool wantOn = (strcmp(desired, "ON") == 0);
    if (!wantOn) {
      g_localSafetyTrip = false; // Safe OFF / Emergency Stop clears trip latch
    }
    bool applied = setPhysicalRelaySafe(wantOn, wantOn ? "Authenticated cloud ON" : "Authenticated cloud OFF");
    int ackCode = sendHttpsDryRunAck(
        cmdId,
        desired,
        applied,
        applied ? "acknowledged" : "rejected",
        applied ? "Physical D5 applied by UNO R4 WiFi (contact sense UNKNOWN)."
                : "Rejected ON: local safety trip latched.");
    if (ackCode == 200 || ackCode == 409) {
      strncpy(g_lastHandledCmdId, cmdId, sizeof(g_lastHandledCmdId) - 1);
      g_lastHandledCmdId[sizeof(g_lastHandledCmdId) - 1] = '\0';
    }
    return;
#else
    Serial.println("[SAFETY] Refused physical command while D5 safety lock is active.");
    (void)sendHttpsDryRunAck(cmdId, desired, false, "rejected", "Rejected by firmware: D5 safety lock active.");
    strncpy(g_lastHandledCmdId, cmdId, sizeof(g_lastHandledCmdId) - 1);
    g_lastHandledCmdId[sizeof(g_lastHandledCmdId) - 1] = '\0';
    return;
#endif
  }

  if (strcmp(mode, "dry_run") != 0) {
    Serial.println("[DRY-RUN] Refused unknown command_mode while D5 safety lock is active.");
    return;
  }

  // Explicitly keep D5 as INPUT (non-actuating dry-run only)
  pinMode(RELAY_PIN, INPUT);
  Serial.print("[DRY-RUN] Received ");
  Serial.print(cmdId);
  Serial.print(" requested=");
  Serial.print(desired);
  Serial.println(" (D5 actuation DISABLED). Sending ACK...");

  int ackCode = sendHttpsDryRunAck(cmdId, desired);
  if (ackCode < 0 || ackCode >= 500) {
    delay(400);
    ackCode = sendHttpsDryRunAck(cmdId, desired);
  }
  Serial.print("[DRY-RUN] ACK HTTP ");
  Serial.println(ackCode);
  if (ackCode == 200 || ackCode == 409) {
    strncpy(g_lastHandledCmdId, cmdId, sizeof(g_lastHandledCmdId) - 1);
    g_lastHandledCmdId[sizeof(g_lastHandledCmdId) - 1] = '\0';
    strncpy(g_lastDryRunState, desired, sizeof(g_lastDryRunState) - 1);
    g_lastDryRunState[sizeof(g_lastDryRunState) - 1] = '\0';
  }
#endif
}

String buildTelemetryJson(const char* sampleId, const char* utcIso) {
  String js = "{";
  js += "\"device_id\":\""; js += kDeviceId; js += "\",";
  js += "\"sample_id\":\""; js += sampleId; js += "\",";
  js += "\"source\":\""; js += kDataSource; js += "\",";
  js += "\"timestamp\":\""; js += utcIso; js += "\",";

  js += "\"voltage\":";
  if (!isnan(g_voltageV)) js += String(g_voltageV, 3); else js += "null";
  js += ",\"current\":";
  if (!isnan(g_currentA)) js += String(g_currentA, 4); else js += "null";
  js += ",\"temperature\":";
  if (!isnan(g_temperatureC)) js += String(g_temperatureC, 2); else js += "null";
  js += ",\"vibration\":";
  if (!isnan(g_vibrationRmsG)) js += String(g_vibrationRmsG, 4); else js += "null";
  js += ",\"relay_status\":\"UNKNOWN\"";
  js += "}";
  return js;
}

void printSerialDiagnostics(const char* previewJson) {
  Serial.println();
  Serial.println("========================================");
  Serial.print("RETROGUARD INTEGRATED (");
  Serial.print(RETROGUARD_CLOUD_TELEMETRY_ENABLED ? "CLOUD MODE" : "LOCAL READ-ONLY");
  Serial.println(")");
  Serial.print("INA219 [0x"); Serial.print(g_inaAddr, HEX); Serial.print("]: ");
  if (!isnan(g_voltageV)) {
    Serial.print("V="); Serial.print(g_voltageV, 3);
    Serial.print("V | I="); Serial.print(g_currentMa, 2);
    Serial.print("mA ("); Serial.print(g_currentA, 4);
    Serial.print("A) | P="); Serial.print(g_powerMw, 2);
    Serial.print("mW ("); Serial.print(g_powerW, 4); Serial.println("W)");
  } else {
    Serial.println("UNAVAILABLE / ERROR (null)");
  }

  Serial.print("MPU6050: ");
  if (!isnan(g_vibrationRmsG)) {
    Serial.print("XYZ=("); Serial.print(g_rawAccX, 3); Serial.print(",");
    Serial.print(g_rawAccY, 3); Serial.print(","); Serial.print(g_rawAccZ, 3);
    Serial.print(")g | DynRMS="); Serial.print(g_vibrationRmsG, 4); Serial.println("g");
  } else {
    Serial.println("UNAVAILABLE / ERROR (null)");
  }

  Serial.print("DS18B20: ");
  if (!isnan(g_temperatureC)) {
    Serial.print(g_temperatureC, 2); Serial.println(" C");
  } else {
    Serial.println("UNAVAILABLE / ERROR (null)");
  }

  Serial.print("JSON   : ");
  Serial.println(previewJson);
  Serial.println("========================================");
}

// ============================================================================
//  SETUP & NON-BLOCKING LOOP
// ============================================================================
void setup() {
  Serial.begin(115200);
  unsigned long waitSerial = millis();
  while (!Serial && (millis() - waitSerial) < 2500UL) delay(10);

  // Explicit safety: keep D5 locked OFF / high-Z until dual compile flags are unlocked
  initRelaySafeOff();

  Serial.println();
  Serial.println("============================================================");
  Serial.println("  RETROGUARD — Integrated Cloud Monitor (UNO R4 WiFi)");
  Serial.println(RETROGUARD_CLOUD_TELEMETRY_ENABLED
                     ? "  Mode: CLOUD TELEMETRY ENABLED (source=hardware)"
                     : "  Mode: LOCAL READ-ONLY DIAGNOSTIC (no cloud POST yet)");
  Serial.println("  Relay D5 Control: DISABLED (safe high-Z INPUT)");
  Serial.println("============================================================");

  RTC.begin();
  Wire.begin();
  Wire.setClock(100000UL);
  MPU_I2C.begin();
  MPU_I2C.setClock(100000UL);

  printBusScan(Wire, "Wire (A4/A5)");
  printBusScan(MPU_I2C, "Wire1 (Qwiic)");

  g_oledReady = initOLED();
  g_inaReady = initINA219();
  g_mpuReady = initMPU6050();
  g_tempReady = initDS18B20();

  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("[WIFI] ESP32-S3 WiFiS3 module unavailable.");
    g_wifiModuleOk = false;
  } else {
    g_wifiModuleOk = true;
    Serial.print("[WIFI] ESP32-S3 Firmware: ");
    Serial.println(WiFi.firmwareVersion());
    if (RETROGUARD_CLOUD_TELEMETRY_ENABLED == 1 && !hasDeviceIngestKey()) {
      Serial.println("[CLOUD] ACTION REQUIRED: Set SECRET_DEVICE_INGEST_KEY in arduino_secrets.h before cloud POSTs.");
    }
    if (!hasWifiSecrets()) {
      Serial.println("[WIFI] Placeholder credentials active (running local sensors without Wi-Fi).");
    } else if (maintainWifi()) {
      // Allow ESP32-S3 modem up to 3s to finish initial SNTP UTC acquisition
      unsigned long syncDeadline = millis() + 3000UL;
      while (!syncUtcClockIfNeeded(true) && millis() < syncDeadline) {
        delay(250);
      }
      if (!g_rtcSynced) {
        Serial.println("[TIME] Waiting for ESP32-S3 SNTP sync (loop will retry every 1s).");
      }
    }
  }
}

void loop() {
  unsigned long now = millis();

  // 1. Non-blocking Wi-Fi & UTC RTC maintenance (never blocks sensors if offline)
  bool wifiOnline = maintainWifi();
  if (wifiOnline) {
    syncUtcClockIfNeeded();
    if (!g_cloudHealthChecked) {
      g_cloudHealthChecked = true;
      g_lastCloudHttp = sendHttpsGetHealth();
    }
  }

  // 2. Periodic sensor sampling every 1000 ms
  if (g_lastReadMs == 0 || (now - g_lastReadMs) >= kSensorIntervalMs) {
    g_lastReadMs = now;
    readINA219();
    readMPU6050();
    readDS18B20();
    enforceLocalSafetyAndWatchdog(now);

    char isoPreview[28] = "UNSYNCED_RTC_LOCAL_ONLY";
    if (g_rtcSynced) {
      RTCTime t;
      RTC.getTime(t);
      if (t.getYear() >= 2024) {
        snprintf(isoPreview, sizeof(isoPreview), "%sZ", t.toString().c_str());
      }
    }
    String preview = buildTelemetryJson("preview", isoPreview);
    printSerialDiagnostics(preview.c_str());
  }

  // 3. OLED page switching every 2500 ms
  if (g_lastOledMs == 0 || (now - g_lastOledMs) >= kOledIntervalMs) {
    g_lastOledMs = now;
    updateOLED();
  }

#if RETROGUARD_CLOUD_TELEMETRY_ENABLED == 1
  // 4. Authenticated HTTPS Telemetry Transmission (with duplicate-safe retries)
  if (wifiOnline && hasDeviceIngestKey() && syncUtcClockIfNeeded()) {
    if (g_hasPendingFrame) {
      if (now >= g_nextRetryMs) {
        String respBody;
        int code = sendHttpsTelemetry(g_pendingJson, respBody);
        g_lastCloudHttp = code;
        if (code == 201 || code == 200 || code == 409) {
          g_lastCloudOkMs = now;
          Serial.print("[CLOUD] Retry accepted sample ");
          Serial.print(g_pendingSampleId);
          Serial.print(" -> HTTP ");
          Serial.println(code);
          g_hasPendingFrame = false;
          if (code == 201) processPendingDryRunCommand(respBody);
        } else {
          g_pendingRetries++;
          if (code == 400 || code == 401 || code == 403 || g_pendingRetries >= kMaxTxRetries) {
            Serial.print("[CLOUD] Dropping frame after HTTP ");
            Serial.print(code);
            Serial.print(" | ");
            Serial.println(respBody);
            g_hasPendingFrame = false;
          } else {
            g_nextRetryMs = now + (1000UL << (g_pendingRetries - 1));
          }
        }
      }
    } else if ((now - g_lastCloudTxMs) >= kCloudTxIntervalMs) {
      g_lastCloudTxMs = now;
      bool anyValid = !isnan(g_voltageV) || !isnan(g_currentA) ||
                      !isnan(g_temperatureC) || !isnan(g_vibrationRmsG);
      if (!anyValid) {
        Serial.println("[CLOUD] Skipping POST: all 4 sensor channels currently unavailable.");
      } else {
        RTCTime t;
        RTC.getTime(t);
        if (t.getYear() < 2024) {
          Serial.println("[CLOUD] Skipping POST: RTC year < 2024; awaiting valid UTC sync.");
          return;
        }
        unsigned long epoch = static_cast<unsigned long>(t.getUnixTime());
        char isoUtc[28];
        snprintf(isoUtc, sizeof(isoUtc), "%sZ", t.toString().c_str());
        snprintf(g_pendingSampleId, sizeof(g_pendingSampleId), "hw-001-%lu-%lu", epoch, g_sampleSeq++);

        g_pendingJson = buildTelemetryJson(g_pendingSampleId, isoUtc);
        String respBody;
        int code = sendHttpsTelemetry(g_pendingJson, respBody);
        g_lastCloudHttp = code;

        if (code == 201 || code == 200 || code == 409) {
          g_lastCloudOkMs = now;
          Serial.print("[CLOUD] OK ");
          Serial.print(g_pendingSampleId);
          Serial.print(" -> HTTP ");
          Serial.println(code);
          if (code == 201) processPendingDryRunCommand(respBody);
        } else if (code == 422) {
          Serial.print("[CLOUD] Recorded partial/invalid diagnostic (422): ");
          Serial.println(respBody);
        } else if (code == 400 || code == 401 || code == 403) {
          Serial.print("[CLOUD] Rejected HTTP ");
          Serial.print(code);
          Serial.print(" | ");
          Serial.println(respBody);
        } else {
          g_hasPendingFrame = true;
          g_pendingRetries = 1;
          g_nextRetryMs = now + 1000UL;
          Serial.print("[CLOUD] Transient HTTP ");
          Serial.print(code);
          Serial.println("; retrying with same sample_id.");
        }
      }
    }
  }
#endif

  delay(10);
}
