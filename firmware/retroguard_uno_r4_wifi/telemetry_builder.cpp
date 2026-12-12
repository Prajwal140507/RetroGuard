#include "telemetry_builder.h"
#include "retroguard_config.h"
#include <ArduinoJson.h>
#include <stdio.h>

namespace RetroGuardTelemetry {

bool buildSampleId(unsigned long utcEpoch, unsigned long sequence, char* outBuf, size_t bufLen) {
  if (outBuf == nullptr || bufLen < 32 || utcEpoch == 0) {
    return false;
  }
  int written = snprintf(outBuf, bufLen, "%s-%lu-%lu", RETROGUARD_DEVICE_ID, utcEpoch, sequence);
  return written > 0 && static_cast<size_t>(written) < bufLen;
}

bool serializePayload(
    const RetroGuardSensors::TelemetrySample& sample,
    const char* sampleId,
    const char* utcIsoTimestamp,
    String& outJson) {
  if (sampleId == nullptr || utcIsoTimestamp == nullptr) {
    return false;
  }

  JsonDocument doc;
  doc["device_id"] = RETROGUARD_DEVICE_ID;
  doc["sample_id"] = sampleId;
  doc["source"] = RETROGUARD_DATA_SOURCE;
  doc["timestamp"] = utcIsoTimestamp;

  if (sample.voltageValid) {
    doc["voltage"] = serialized(String(sample.voltageV, 3));
  } else {
    doc["voltage"] = nullptr;
  }

  if (sample.currentValid) {
    doc["current"] = serialized(String(sample.currentA, 4));
  } else {
    doc["current"] = nullptr;
  }

  if (sample.temperatureValid) {
    doc["temperature"] = serialized(String(sample.temperatureC, 2));
  } else {
    doc["temperature"] = nullptr;
  }

  if (sample.vibrationValid) {
    doc["vibration"] = serialized(String(sample.vibrationG, 4));
  } else {
    doc["vibration"] = nullptr;
  }

  doc["relay_status"] = sample.relayStatus;

  outJson = "";
  size_t len = serializeJson(doc, outJson);
  return len > 0;
}

} // namespace RetroGuardTelemetry
