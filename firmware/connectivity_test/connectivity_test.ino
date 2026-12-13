/*
 * RETROGUARD — Phase 9B Step 1: Standalone Connectivity-Only Test Sketch
 * Board Target: Arduino UNO R4 WiFi (FQBN: arduino:renesas_uno:unor4wifi)
 * Institution : The National Institute of Engineering (NIE), Mysuru
 *
 * PURPOSE (Connectivity Verification ONLY):
 *   1. Verify onboard ESP32-S3 WiFiS3 radio presence and firmware version.
 *   2. Connect to 2.4 GHz Wi-Fi using gitignored credentials (`arduino_secrets.h`).
 *   3. Acquire and display local IPv4 address, gateway IP, and RSSI (dBm).
 *   4. Establish a verified TLS 443 HTTPS connection via WiFiSSLClient
 *      using the ESP32-S3 built-in Root CA bundle (certificate validation enabled).
 *   5. Query GET /api/v1/health on https://retroguard-backend.onrender.com and parse HTTP status.
 *   6. Handle network failures gracefully and perform bounded automatic reconnection.
 *
 * STRICT SAFETY & SCOPE GUARDRAILS:
 *   - Does NOT configure or actuate any relay or motor pins (no D5, no relay actuation).
 *   - Does NOT read sensors or send fabricated telemetry to POST /api/v1/telemetry.
 *   - Does NOT print Wi-Fi passwords or API keys over Serial.
 *   - Does NOT disable SSL/TLS certificate verification.
 */

#include <WiFiS3.h>
#include <WiFiSSLClient.h>
#include <string.h>

#if defined(__has_include)
  #if __has_include("arduino_secrets.h")
    #include "arduino_secrets.h"
    #define RETROGUARD_USING_PLACEHOLDER_SECRETS 0
  #else
    #include "arduino_secrets.example.h"
    #define RETROGUARD_USING_PLACEHOLDER_SECRETS 1
  #endif
#else
  #include "arduino_secrets.h"
  #define RETROGUARD_USING_PLACEHOLDER_SECRETS 0
#endif

namespace {

constexpr char kBackendHost[] = "retroguard-backend.onrender.com";
constexpr uint16_t kBackendHttpsPort = 443;
constexpr char kHealthEndpoint[] = "/api/v1/health";

// Timing constants (non-blocking loop)
constexpr unsigned long kWifiRetryMinMs = 5000UL;
constexpr unsigned long kWifiRetryMaxMs = 30000UL;
constexpr unsigned long kHealthCheckIntervalMs = 15000UL;
// Render Free tier cold start can take up to 45-60 s on the very first probe
constexpr unsigned long kHttpsResponseTimeoutMs = 45000UL;

WiFiSSLClient g_sslClient;
bool g_moduleReady = false;
bool g_wasConnected = false;
unsigned long g_wifiBackoffMs = kWifiRetryMinMs;
unsigned long g_lastWifiAttemptMs = 0;
unsigned long g_lastHealthCheckMs = 0;
unsigned long g_probeCount = 0;

bool usingPlaceholderCredentials() {
  return RETROGUARD_USING_PLACEHOLDER_SECRETS == 1 ||
         strcmp(SECRET_WIFI_SSID, "YOUR_WIFI_SSID") == 0 ||
         strlen(SECRET_WIFI_SSID) == 0;
}

void printNetworkDetails() {
  Serial.println("[WIFI] Connected successfully.");
  Serial.print("[WIFI]   SSID    : ");
  Serial.println(WiFi.SSID());
  Serial.print("[WIFI]   IP Addr : ");
  Serial.println(WiFi.localIP());
  Serial.print("[WIFI]   Gateway : ");
  Serial.println(WiFi.gatewayIP());
  Serial.print("[WIFI]   RSSI    : ");
  Serial.print(WiFi.RSSI());
  Serial.println(" dBm");
}

bool maintainWifiConnection() {
  if (!g_moduleReady) {
    return false;
  }

  int status = WiFi.status();
  if (status == WL_CONNECTED) {
    if (!g_wasConnected) {
      g_wasConnected = true;
      g_wifiBackoffMs = kWifiRetryMinMs;
      printNetworkDetails();
      // Trigger an immediate HTTPS health check upon initial connect / reconnect
      g_lastHealthCheckMs = 0;
    }
    return true;
  }

  if (g_wasConnected) {
    g_wasConnected = false;
    Serial.println("[WIFI] WARNING: Wi-Fi connection lost. Starting bounded automatic reconnection...");
  }

  if (usingPlaceholderCredentials()) {
    return false;
  }

  unsigned long now = millis();
  if (g_lastWifiAttemptMs != 0 && (now - g_lastWifiAttemptMs) < g_wifiBackoffMs) {
    return false;
  }

  g_lastWifiAttemptMs = now;
  Serial.print("[WIFI] Attempting connection to 2.4 GHz SSID '");
  Serial.print(SECRET_WIFI_SSID);
  Serial.println("' (password hidden)...");

  // WiFi.begin blocks briefly during association on UNO R4 WiFi
  int attemptStatus = WiFi.begin(SECRET_WIFI_SSID, SECRET_WIFI_PASS);
  if (attemptStatus == WL_CONNECTED && WiFi.localIP() != IPAddress(0, 0, 0, 0)) {
    g_wasConnected = true;
    g_wifiBackoffMs = kWifiRetryMinMs;
    printNetworkDetails();
    g_lastHealthCheckMs = 0;
    return true;
  }

  g_wifiBackoffMs = min(g_wifiBackoffMs * 2UL, kWifiRetryMaxMs);
  Serial.print("[WIFI] Association not ready yet (status=");
  Serial.print(attemptStatus);
  Serial.print("). Next retry in ");
  Serial.print(g_wifiBackoffMs / 1000UL);
  Serial.println(" s.");
  return false;
}

int parseHttpStatusCode(const String& statusLine) {
  // Expected format: "HTTP/1.1 200 OK"
  int firstSpace = statusLine.indexOf(' ');
  if (firstSpace < 0) {
    return -1;
  }
  int secondSpace = statusLine.indexOf(' ', firstSpace + 1);
  String codeStr = (secondSpace > firstSpace)
                       ? statusLine.substring(firstSpace + 1, secondSpace)
                       : statusLine.substring(firstSpace + 1);
  codeStr.trim();
  return codeStr.toInt();
}

void probeBackendHealth() {
  g_probeCount++;
  Serial.println();
  Serial.print("[HTTPS] Probe #");
  Serial.print(g_probeCount);
  Serial.print(" -> Connecting with TLS verification to ");
  Serial.print(kBackendHost);
  Serial.print(":");
  Serial.println(kBackendHttpsPort);

  unsigned long startMs = millis();
  // WiFiSSLClient uses the ESP32-S3 embedded Root CA bundle (cacrt_all.pem);
  // certificate validation stays strictly active.
  if (!g_sslClient.connect(kBackendHost, kBackendHttpsPort)) {
    Serial.println("[HTTPS] ERROR: TLS handshake or TCP connection failed.");
    Serial.println("[HTTPS]   Tips: check internet access on Wi-Fi and verify ESP32-S3 firmware via Tools > Firmware Updater.");
    g_sslClient.stop();
    return;
  }

  g_sslClient.print("GET ");
  g_sslClient.print(kHealthEndpoint);
  g_sslClient.println(" HTTP/1.1");
  g_sslClient.print("Host: ");
  g_sslClient.println(kBackendHost);
  g_sslClient.println("User-Agent: RetroGuard-ConnectivityCheck/1.0");
  g_sslClient.println("Accept: application/json");
  g_sslClient.println("Connection: close");
  g_sslClient.println();

  // Wait cleanly for status line while tolerating Render Free tier cold start
  unsigned long waitStart = millis();
  while (g_sslClient.connected() && !g_sslClient.available()) {
    if ((millis() - waitStart) > kHttpsResponseTimeoutMs) {
      Serial.println("[HTTPS] ERROR: Timed out waiting for HTTP response headers.");
      g_sslClient.stop();
      return;
    }
    delay(25);
  }

  if (!g_sslClient.available()) {
    Serial.println("[HTTPS] ERROR: Server closed connection before sending HTTP status.");
    g_sslClient.stop();
    return;
  }

  String statusLine = g_sslClient.readStringUntil('\n');
  statusLine.trim();
  int httpCode = parseHttpStatusCode(statusLine);

  // Skip remaining headers until blank line
  while (g_sslClient.connected() || g_sslClient.available()) {
    if (!g_sslClient.available()) {
      if ((millis() - waitStart) > kHttpsResponseTimeoutMs) break;
      delay(10);
      continue;
    }
    String hdr = g_sslClient.readStringUntil('\n');
    if (hdr == "\r" || hdr.length() == 0) {
      break;
    }
  }

  // Read JSON response body cleanly
  String body = "";
  unsigned long bodyStart = millis();
  while ((g_sslClient.connected() || g_sslClient.available()) && (millis() - bodyStart) < 3000UL) {
    while (g_sslClient.available()) {
      char c = static_cast<char>(g_sslClient.read());
      if (body.length() < 512) {
        body += c;
      }
    }
    if (!g_sslClient.connected() && !g_sslClient.available()) {
      break;
    }
    delay(5);
  }
  g_sslClient.stop();

  unsigned long elapsedMs = millis() - startMs;
  Serial.print("[HTTPS] Status   : HTTP ");
  Serial.print(httpCode);
  Serial.print(" (");
  Serial.print(statusLine);
  Serial.print(") in ");
  Serial.print(elapsedMs);
  Serial.println(" ms");

  body.trim();
  Serial.print("[HTTPS] Response : ");
  Serial.println(body);

  if (httpCode == 200) {
    Serial.println("[RESULT] PASS — Arduino UNO R4 WiFi verified Wi-Fi + IP + TLS HTTPS to Render backend.");
  } else {
    Serial.println("[RESULT] WARN — Unexpected HTTP status from health endpoint.");
  }
}

} // namespace

void setup() {
  Serial.begin(115200);
  unsigned long waitSerial = millis();
  while (!Serial && (millis() - waitSerial) < 2500UL) {
    delay(10);
  }

  Serial.println();
  Serial.println("============================================================");
  Serial.println("  RETROGUARD — UNO R4 WiFi Connectivity-Only Verification");
  Serial.println("  Target Backend: https://retroguard-backend.onrender.com");
  Serial.println("  Relay / Motor / Sensors: Intentionally Unconfigured");
  Serial.println("============================================================");

  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("[WIFI] FATAL: Communication with onboard ESP32-S3 WiFiS3 module failed.");
    g_moduleReady = false;
    return;
  }
  g_moduleReady = true;

  String fv = WiFi.firmwareVersion();
  Serial.print("[WIFI] ESP32-S3 Firmware Version: ");
  Serial.println(fv);
  if (fv < String(WIFI_FIRMWARE_LATEST_VERSION)) {
    Serial.println("[WIFI] NOTE: Newer ESP32-S3 Wi-Fi firmware available via Tools > Firmware Updater.");
  }

  if (usingPlaceholderCredentials()) {
    Serial.println("[CONFIG] ACTION REQUIRED: Copy arduino_secrets.example.h -> arduino_secrets.h");
    Serial.println("[CONFIG] and enter your 2.4 GHz Wi-Fi SSID and password before testing.");
    return;
  }

  maintainWifiConnection();
}

void loop() {
  if (!g_moduleReady || usingPlaceholderCredentials()) {
    delay(1000);
    return;
  }

  if (!maintainWifiConnection()) {
    delay(200);
    return;
  }

  unsigned long now = millis();
  if (g_lastHealthCheckMs == 0 || (now - g_lastHealthCheckMs) >= kHealthCheckIntervalMs) {
    g_lastHealthCheckMs = now;
    probeBackendHealth();
  }

  delay(100);
}
