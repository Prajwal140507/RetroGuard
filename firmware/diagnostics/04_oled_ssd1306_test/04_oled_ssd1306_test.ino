/*
 * RETROGUARD — Phase 9C Diagnostic 04: SSD1306 128x64 OLED Verification
 * Board Target : Arduino UNO R4 WiFi (arduino:renesas_uno:unor4wifi)
 * Bus          : Wire (A4 SDA / A5 SCL), address 0x3C (also checks 0x3D)
 * Safety       : Strictly read-only. Does NOT touch relay pin D5 or actuate motor.
 */

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

namespace {

constexpr int kScreenWidth = 128;
constexpr int kScreenHeight = 64;
constexpr int kOledReset = -1;
constexpr uint8_t kOledAddrPrimary = 0x3C;
constexpr uint8_t kOledAddrAlt = 0x3D;
constexpr unsigned long kPageIntervalMs = 2500UL;

Adafruit_SSD1306 g_display(kScreenWidth, kScreenHeight, &Wire, kOledReset);
bool g_oledReady = false;
uint8_t g_foundAddr = 0;
int g_page = 0;
unsigned long g_lastPageMs = 0;

uint8_t probeOledAddress() {
  Wire.beginTransmission(kOledAddrPrimary);
  if (Wire.endTransmission() == 0) return kOledAddrPrimary;
  Wire.beginTransmission(kOledAddrAlt);
  if (Wire.endTransmission() == 0) return kOledAddrAlt;
  return 0;
}

void drawTestPage(int page) {
  if (!g_oledReady) return;
  g_display.clearDisplay();
  g_display.setTextSize(1);
  g_display.setTextColor(SSD1306_WHITE);
  g_display.drawRect(0, 0, 128, 64, SSD1306_WHITE);

  g_display.setCursor(6, 5);
  g_display.println("RETROGUARD OLED TEST");
  g_display.drawLine(0, 15, 127, 15, SSD1306_WHITE);

  if (page == 0) {
    g_display.setCursor(6, 22);
    g_display.print("Bus : Wire (0x");
    g_display.print(g_foundAddr, HEX);
    g_display.println(")");
    g_display.setCursor(6, 34);
    g_display.println("Size: 128 x 64");
    g_display.setCursor(6, 48);
    g_display.println("Relay/Motor: DISABLED");
  } else {
    g_display.setCursor(6, 22);
    g_display.println("Page Cycle: 2500 ms");
    g_display.setCursor(6, 34);
    g_display.print("Uptime: ");
    g_display.print(millis() / 1000UL);
    g_display.println(" s");
    g_display.setCursor(6, 48);
    g_display.println("Status: DISPLAY OK");
  }
  g_display.display();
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
  Serial.println("  RETROGUARD — Diagnostic 04: SSD1306 OLED (Wire)");
  Serial.println("  Relay/Motor GPIO D5: Untouched (Disabled)");
  Serial.println("======================================================");

  Wire.begin();
  Wire.setClock(100000UL);

  g_foundAddr = probeOledAddress();
  if (g_foundAddr == 0) {
    Serial.println("[OLED] ERROR: Neither 0x3C nor 0x3D ACKed on Wire (A4/A5).");
    return;
  }

  g_oledReady = g_display.begin(SSD1306_SWITCHCAPVCC, g_foundAddr);
  if (g_oledReady) {
    Serial.print("[OLED] PASS — SSD1306 initialized on Wire at 0x");
    Serial.println(g_foundAddr, HEX);
    drawTestPage(0);
  } else {
    Serial.println("[OLED] ERROR — display.begin() failed (check RAM or SSD1306/SH1106 IC).");
  }
}

void loop() {
  if (!g_oledReady) {
    delay(500);
    return;
  }

  unsigned long now = millis();
  if ((now - g_lastPageMs) >= kPageIntervalMs) {
    g_lastPageMs = now;
    g_page = (g_page + 1) % 2;
    drawTestPage(g_page);
    Serial.print("[OLED] Rendered page ");
    Serial.println(g_page + 1);
  }
  delay(25);
}
