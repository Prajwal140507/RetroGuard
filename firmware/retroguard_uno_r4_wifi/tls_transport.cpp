#include "tls_transport.h"
#include "retroguard_config.h"
#include <ArduinoHttpClient.h>
#include <WiFiS3.h>
#include <WiFiSSLClient.h>

namespace {
const char* s_host = nullptr;
uint16_t s_port = 443;
const char* s_deviceKey = nullptr;
const char* s_customRootCa = nullptr;

WiFiSSLClient s_sslClient;
HttpClient* s_httpClient = nullptr;

void ensureClientPrepared() {
  if (s_customRootCa != nullptr && s_customRootCa[0] != '\0') {
    s_sslClient.setCACert(s_customRootCa);
  }
  if (s_httpClient == nullptr && s_host != nullptr) {
    s_httpClient = new HttpClient(s_sslClient, s_host, s_port);
    s_httpClient->setHttpResponseTimeout(RETROGUARD_HTTP_TIMEOUT_MS);
  }
}
} // namespace

namespace RetroGuardTransport {

void begin(const char* host, uint16_t port, const char* deviceIngestKey, const char* optionalRootCaPem) {
  s_host = host;
  s_port = port;
  s_deviceKey = deviceIngestKey;
  s_customRootCa = optionalRootCaPem;

  if (s_httpClient != nullptr) {
    delete s_httpClient;
    s_httpClient = nullptr;
  }
  ensureClientPrepared();
}

int pingBackendHealth(const char* healthPath) {
  ensureClientPrepared();
  if (s_httpClient == nullptr || healthPath == nullptr) {
    return -1;
  }

  // Tolerate Render Free tier cold start (observed >45s on initial wake, 16.9s on follow-up)
  s_httpClient->setHttpResponseTimeout(RETROGUARD_WAKE_TIMEOUT_MS);
  int status = -1;
  for (int attempt = 1; attempt <= 2; ++attempt) {
    s_httpClient->stop();
    int err = s_httpClient->get(healthPath);
    if (err == 0) {
      status = s_httpClient->responseStatusCode();
      (void)s_httpClient->responseBody();
      s_httpClient->stop();
      if (status == 200) {
        break;
      }
      Serial.print("[HTTPS] Health ping attempt ");
      Serial.print(attempt);
      Serial.print(" returned HTTP ");
      Serial.println(status);
    } else {
      Serial.print("[HTTPS] Health ping socket/TLS error (attempt ");
      Serial.print(attempt);
      Serial.print("): ");
      Serial.println(err);
      s_httpClient->stop();
      status = err;
    }
    if (attempt == 1) {
      delay(1500);
    }
  }
  s_httpClient->setHttpResponseTimeout(RETROGUARD_HTTP_TIMEOUT_MS);

  Serial.print("[HTTPS] Backend health status: HTTP ");
  Serial.println(status);
  return status;
}

PostResult postTelemetry(const char* endpointPath, const String& jsonBody) {
  PostResult res{false, false, -1};
  ensureClientPrepared();
  if (s_httpClient == nullptr || endpointPath == nullptr || s_deviceKey == nullptr) {
    return res;
  }

  s_httpClient->stop();
  s_httpClient->beginRequest();
  int err = s_httpClient->post(endpointPath);
  if (err != 0) {
    Serial.print("[HTTPS] TLS/socket connect error: ");
    Serial.println(err);
    s_httpClient->stop();
    res.httpStatus = err;
    res.retryable = true;
    return res;
  }

  s_httpClient->sendHeader("Content-Type", "application/json");
  s_httpClient->sendHeader("X-Device-Key", s_deviceKey);
  s_httpClient->sendHeader("User-Agent", "RetroGuard-UNO-R4-WiFi/1.0");
  s_httpClient->sendHeader("Connection", "close");
  s_httpClient->sendHeader("Content-Length", jsonBody.length());
  s_httpClient->beginBody();
  s_httpClient->print(jsonBody);
  s_httpClient->endRequest();

  int status = s_httpClient->responseStatusCode();
  String body = s_httpClient->responseBody();
  s_httpClient->stop();

  res.httpStatus = status;
  if (status == 201 || status == 200) {
    res.persisted = true;
    res.retryable = false;
  } else if (status == 409) {
    // Backend safely deduplicated an already-stored sample_id
    res.persisted = true;
    res.retryable = false;
  } else if (status == 429 || status >= 500 || status <= 0) {
    res.persisted = false;
    res.retryable = true;
  } else {
    // 400 / 401 / 403 -> non-retryable payload or auth error (do not spam retries)
    res.persisted = false;
    res.retryable = false;
    Serial.print("[HTTPS] Rejected HTTP ");
    Serial.print(status);
    Serial.print(" | body=");
    Serial.println(body);
  }

  return res;
}

} // namespace RetroGuardTransport
