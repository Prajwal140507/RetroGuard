#ifndef RETROGUARD_TELEMETRY_BUILDER_H
#define RETROGUARD_TELEMETRY_BUILDER_H

#include "sensor_interface.h"
#include <Arduino.h>

namespace RetroGuardTelemetry {

/**
 * Build a globally unique sample identifier ("hw-001-<epoch>-<seq>") that stays
 * identical across bounded HTTP retries so the backend deduplicates safely (HTTP 409).
 */
bool buildSampleId(unsigned long utcEpoch, unsigned long sequence, char* outBuf, size_t bufLen);

/**
 * Serialize a TelemetrySample into the standard RetroGuard POST /api/v1/telemetry JSON payload.
 * Disconnected/invalid channels are explicitly encoded as JSON null (never sentinel -999).
 */
bool serializePayload(
    const RetroGuardSensors::TelemetrySample& sample,
    const char* sampleId,
    const char* utcIsoTimestamp,
    String& outJson);

} // namespace RetroGuardTelemetry

#endif // RETROGUARD_TELEMETRY_BUILDER_H
