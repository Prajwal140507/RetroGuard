#ifndef RETROGUARD_TLS_TRANSPORT_H
#define RETROGUARD_TLS_TRANSPORT_H

#include <Arduino.h>

namespace RetroGuardTransport {

struct PostResult {
  bool persisted;     // True on HTTP 201 Created or 409 Conflict (already recorded safely)
  bool retryable;     // True on network timeout / socket failure / HTTP 429 / HTTP 5xx
  int httpStatus;     // HTTP status code (or <= 0 for local socket/TLS error)
};

/**
 * Configure HTTPS transport.
 * By default uses UNO R4 WiFi's built-in ESP32-S3 Root CA trust store (cacrt_all.pem),
 * which includes Google Trust Services GTS Roots matching Render's TLS chain.
 * Never pass NULL to setCACert() and never disable certificate validation.
 */
void begin(const char* host, uint16_t port, const char* deviceIngestKey, const char* optionalRootCaPem = nullptr);

/**
 * Send one telemetry JSON frame over HTTPS (TLS 443) to POST /api/v1/telemetry with X-Device-Key.
 * Preserves duplicate-safe retry semantics when the caller keeps the same sample_id.
 */
PostResult postTelemetry(const char* endpointPath, const String& jsonBody);

/** Optional GET /api/v1/health wake check on startup (tolerates Render free-tier cold start). */
int pingBackendHealth(const char* healthPath);

} // namespace RetroGuardTransport

#endif // RETROGUARD_TLS_TRANSPORT_H
