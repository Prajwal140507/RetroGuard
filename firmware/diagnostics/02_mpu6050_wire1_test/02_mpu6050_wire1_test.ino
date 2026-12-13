/*
 * RETROGUARD — Phase 9C Diagnostic 02: MPU6050 Wire1 Verification & Dynamic RMS
 * Board Target : Arduino UNO R4 WiFi (arduino:renesas_uno:unor4wifi)
 * Bus          : Wire1 (Qwiic 3.3V), address 0x68 (also scans Wire for wiring confirmation)
 * Safety       : Strictly read-only. Does NOT touch relay pin D5 or actuate motor.
 *
 * DIAGNOSTIC FIXES INVESTIGATED HERE:
 *   1. Scans BOTH Wire1 (Qwiic) and Wire (A4/A5) to verify physical bus & address (0x68 / 0x69).
 *   2. Checks WHO_AM_I (0x75) and reads back PWR_MGMT_1 (0x6B) to confirm SLEEP bit cleared.
 *   3. Avoids endTransmission(false) repeated-start issues on RA4M1 Wire1 by using stop=true.
 *   4. Flags stuck all-zero registers (0.000, 0.000, 0.000 g) as INVALID instead of quiet zero!
 *   5. Computes dynamic RMS acceleration magnitude (subtracting static ~1 g gravity baseline).
 */

#include <Wire.h>
#include <math.h>

namespace {

constexpr uint8_t kMpuAddrPrimary = 0x68;
constexpr uint8_t kMpuAddrAlt = 0x69;
constexpr uint8_t kRegPwrMgmt1 = 0x6B;
constexpr uint8_t kRegConfig = 0x1A;
constexpr uint8_t kRegAccelConfig = 0x1C;
constexpr uint8_t kRegAccelXoutH = 0x3B;
constexpr uint8_t kRegWhoAmI = 0x75;
constexpr float kAccelLsbPerG = 16384.0f; // +/- 2 g range

constexpr size_t kBurstSamples = 32;
constexpr unsigned long kReportIntervalMs = 1000UL;

TwoWire* g_activeBus = &Wire1;
const char* g_activeBusName = "Wire1 (Qwiic)";
uint8_t g_activeAddr = kMpuAddrPrimary;
bool g_mpuReady = false;
unsigned long g_lastReportMs = 0;

bool i2cPing(TwoWire& bus, uint8_t addr) {
  bus.beginTransmission(addr);
  return bus.endTransmission() == 0;
}

bool writeRegister(TwoWire& bus, uint8_t addr, uint8_t reg, uint8_t val) {
  bus.beginTransmission(addr);
  bus.write(reg);
  bus.write(val);
  return bus.endTransmission(true) == 0;
}

bool readRegisters(TwoWire& bus, uint8_t addr, uint8_t startReg, uint8_t* outBuf, size_t count) {
  bus.beginTransmission(addr);
  bus.write(startReg);
  // Use stop=true for clean RA4M1 Wire1 transaction
  if (bus.endTransmission(true) != 0) {
    return false;
  }
  size_t received = bus.requestFrom(addr, count, true);
  if (received < count) {
    while (bus.available()) (void)bus.read();
    return false;
  }
  for (size_t i = 0; i < count; ++i) {
    outBuf[i] = static_cast<uint8_t>(bus.read());
  }
  return true;
}

void scanBus(TwoWire& bus, const char* label) {
  Serial.print("[SCAN] ");
  Serial.print(label);
  Serial.print(": ");
  int found = 0;
  for (uint8_t addr = 0x08; addr <= 0x77; ++addr) {
    if (i2cPing(bus, addr)) {
      Serial.print("0x");
      if (addr < 0x10) Serial.print("0");
      Serial.print(addr, HEX);
      Serial.print(" ");
      found++;
    }
  }
  if (found == 0) Serial.print("(none)");
  Serial.println();
}

bool detectAndInitMpu() {
  scanBus(Wire1, "Wire1 (Qwiic 3.3V)");
  scanBus(Wire, "Wire (A4/A5 5V)");

  if (i2cPing(Wire1, kMpuAddrPrimary)) {
    g_activeBus = &Wire1;
    g_activeBusName = "Wire1 (Qwiic)";
    g_activeAddr = kMpuAddrPrimary;
  } else if (i2cPing(Wire1, kMpuAddrAlt)) {
    g_activeBus = &Wire1;
    g_activeBusName = "Wire1 (Qwiic)";
    g_activeAddr = kMpuAddrAlt;
  } else if (i2cPing(Wire, kMpuAddrPrimary)) {
    g_activeBus = &Wire;
    g_activeBusName = "Wire (A4/A5)";
    g_activeAddr = kMpuAddrPrimary;
    Serial.println("[MPU6050] NOTICE: Detected on Wire (A4/A5) rather than Wire1 (Qwiic)!");
  } else if (i2cPing(Wire, kMpuAddrAlt)) {
    g_activeBus = &Wire;
    g_activeBusName = "Wire (A4/A5)";
    g_activeAddr = kMpuAddrAlt;
    Serial.println("[MPU6050] NOTICE: Detected at 0x69 on Wire (A4/A5) rather than Wire1!");
  } else {
    Serial.println("[MPU6050] ERROR: Not found at 0x68 or 0x69 on either Wire1 or Wire.");
    return false;
  }

  uint8_t whoAmI = 0;
  if (!readRegisters(*g_activeBus, g_activeAddr, kRegWhoAmI, &whoAmI, 1)) {
    Serial.println("[MPU6050] ERROR: Failed to read WHO_AM_I (0x75).");
    return false;
  }
  Serial.print("[MPU6050] Found on ");
  Serial.print(g_activeBusName);
  Serial.print(" addr=0x");
  Serial.print(g_activeAddr, HEX);
  Serial.print(" | WHO_AM_I=0x");
  Serial.println(whoAmI, HEX);

  // Soft reset device, wait, then wake with PLL clock and configure DLPF + +/-2g range
  (void)writeRegister(*g_activeBus, g_activeAddr, kRegPwrMgmt1, 0x80);
  delay(100);
  if (!writeRegister(*g_activeBus, g_activeAddr, kRegPwrMgmt1, 0x01)) {
    Serial.println("[MPU6050] ERROR: Failed writing PWR_MGMT_1 wake byte.");
    return false;
  }
  delay(50);
  (void)writeRegister(*g_activeBus, g_activeAddr, kRegConfig, 0x03);      // 44 Hz DLPF
  (void)writeRegister(*g_activeBus, g_activeAddr, kRegAccelConfig, 0x00); // +/-2 g

  uint8_t pwrCheck = 0xFF;
  if (readRegisters(*g_activeBus, g_activeAddr, kRegPwrMgmt1, &pwrCheck, 1)) {
    Serial.print("[MPU6050] PWR_MGMT_1 readback=0x");
    Serial.print(pwrCheck, HEX);
    Serial.println((pwrCheck & 0x40) == 0 ? " (SLEEP bit cleared - AWAKE)" : " (STILL SLEEPING!)");
    if ((pwrCheck & 0x40) != 0) return false;
  }

  return true;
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
  Serial.println("  RETROGUARD — Diagnostic 02: MPU6050 Wire1 Check");
  Serial.println("  Relay/Motor GPIO D5: Untouched (Disabled)");
  Serial.println("======================================================");

  Wire.begin();
  Wire.setClock(100000UL);
  Wire1.begin();
  Wire1.setClock(100000UL);

  g_mpuReady = detectAndInitMpu();
}

void loop() {
  unsigned long now = millis();
  if (g_lastReportMs != 0 && (now - g_lastReportMs) < kReportIntervalMs) {
    delay(10);
    return;
  }
  g_lastReportMs = now;

  if (!g_mpuReady) {
    Serial.println("[MPU6050] INVALID — Retrying bus scan and initialization...");
    g_mpuReady = detectAndInitMpu();
    return;
  }

  double mags[kBurstSamples];
  float lastX = 0, lastY = 0, lastZ = 0;
  int16_t rawX = 0, rawY = 0, rawZ = 0;
  int allZeroCount = 0;

  for (size_t i = 0; i < kBurstSamples; ++i) {
    uint8_t buf[6] = {0};
    if (!readRegisters(*g_activeBus, g_activeAddr, kRegAccelXoutH, buf, 6)) {
      Serial.println("[MPU6050] ERROR — I2C read failure on register 0x3B.");
      g_mpuReady = false;
      return;
    }

    rawX = static_cast<int16_t>((static_cast<uint16_t>(buf[0]) << 8) | buf[1]);
    rawY = static_cast<int16_t>((static_cast<uint16_t>(buf[2]) << 8) | buf[3]);
    rawZ = static_cast<int16_t>((static_cast<uint16_t>(buf[4]) << 8) | buf[5]);

    if (rawX == 0 && rawY == 0 && rawZ == 0) {
      allZeroCount++;
    }

    lastX = rawX / kAccelLsbPerG;
    lastY = rawY / kAccelLsbPerG;
    lastZ = rawZ / kAccelLsbPerG;
    mags[i] = sqrt(static_cast<double>(lastX) * lastX +
                   static_cast<double>(lastY) * lastY +
                   static_cast<double>(lastZ) * lastZ);
    delay(4);
  }

  double meanMag = 0.0;
  for (size_t i = 0; i < kBurstSamples; ++i) meanMag += mags[i];
  meanMag /= static_cast<double>(kBurstSamples);

  double sumSqDyn = 0.0;
  for (size_t i = 0; i < kBurstSamples; ++i) {
    double d = mags[i] - meanMag;
    sumSqDyn += (d * d);
  }
  double dynRmsG = sqrt(sumSqDyn / static_cast<double>(kBurstSamples));

  // Earth gravity (~1 g) must be visible when chip is awake and functioning
  bool hardwareValid = (allZeroCount < static_cast<int>(kBurstSamples)) && (meanMag > 0.25 && meanMag < 4.0);

  Serial.print("[MPU6050] Raw=(");
  Serial.print(rawX);
  Serial.print(", ");
  Serial.print(rawY);
  Serial.print(", ");
  Serial.print(rawZ);
  Serial.print(") | g=(");
  Serial.print(lastX, 3);
  Serial.print(", ");
  Serial.print(lastY, 3);
  Serial.print(", ");
  Serial.print(lastZ, 3);
  Serial.print(") | |a|=");
  Serial.print(meanMag, 3);
  Serial.print(" g | DynamicRMS=");
  Serial.print(dynRmsG, 4);
  Serial.print(" g | Quality=");
  Serial.println(hardwareValid ? "VALID (Gravity Detected)" : "INVALID (All-zero/Stuck Registers!)");
}
