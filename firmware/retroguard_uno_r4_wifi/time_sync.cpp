#include "time_sync.h"
#include "retroguard_config.h"
#include <NTPClient.h>
#include <RTC.h>
#include <WiFiUdp.h>
#include <stdio.h>

namespace {
WiFiUDP s_udp;
NTPClient s_ntpClient(s_udp, "pool.ntp.org", 0, 60000); // UTC (0 offset)
bool s_ntpStarted = false;
bool s_rtcSynced = false;
unsigned long s_lastSyncMs = 0;
constexpr unsigned long MIN_VALID_EPOCH = 1704067200UL; // 2024-01-01T00:00:00Z
} // namespace

namespace RetroGuardTime {

void begin() {
  RTC.begin();
}

bool syncIfNeeded(bool wifiConnected) {
  unsigned long now = millis();
  if (s_rtcSynced && (now - s_lastSyncMs) < RETROGUARD_NTP_RESYNC_MS) {
    return true;
  }
  if (!wifiConnected) {
    return s_rtcSynced;
  }

  if (!s_ntpStarted) {
    s_ntpClient.begin();
    s_ntpStarted = true;
  }

  if (s_ntpClient.forceUpdate()) {
    unsigned long epoch = s_ntpClient.getEpochTime();
    if (epoch >= MIN_VALID_EPOCH) {
      RTC.setEpoch(epoch);
      s_rtcSynced = true;
      s_lastSyncMs = now;
      Serial.print("[TIME] RTC synchronized via NTP. UTC epoch=");
      Serial.println(epoch);
      return true;
    }
  }

  Serial.println("[TIME] WARNING: NTP time sync failed; retrying later.");
  return s_rtcSynced;
}

bool isSynced() {
  return s_rtcSynced;
}

unsigned long getUnixEpoch() {
  if (!s_rtcSynced) {
    return 0;
  }
  RTCTime currentTime;
  RTC.getTime(currentTime);
  return static_cast<unsigned long>(currentTime.getUnixTime());
}

bool formatUtcIso8601(char* outBuf, size_t bufLen) {
  if (!s_rtcSynced || outBuf == nullptr || bufLen < 21) {
    return false;
  }
  RTCTime currentTime;
  RTC.getTime(currentTime);

  int written = snprintf(
      outBuf,
      bufLen,
      "%04d-%02d-%02dT%02d:%02d:%02dZ",
      currentTime.getYear(),
      Month2int(currentTime.getMonth()),
      currentTime.getDayOfMonth(),
      currentTime.getHour(),
      currentTime.getMinutes(),
      currentTime.getSeconds());
  return written == 20;
}

} // namespace RetroGuardTime
