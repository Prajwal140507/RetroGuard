#ifndef RETROGUARD_TIME_SYNC_H
#define RETROGUARD_TIME_SYNC_H

#include <Arduino.h>

namespace RetroGuardTime {

/** Initialize the Renesas RA4M1 onboard RTC peripheral. */
void begin();

/**
 * Synchronize the onboard RTC from pool.ntp.org (UTC, offset 0) when Wi-Fi is online.
 * Periodically re-syncs every RETROGUARD_NTP_RESYNC_MS.
 * Returns true if the RTC currently holds a valid synchronized UTC epoch (> 2024-01-01).
 */
bool syncIfNeeded(bool wifiConnected);

/** Return true once UTC time has been synchronized from NTP. */
bool isSynced();

/** Return current UTC Unix timestamp in seconds from the onboard RTC. */
unsigned long getUnixEpoch();

/**
 * Format current UTC time from onboard RTC into ISO-8601 string ("YYYY-MM-DDTHH:MM:SSZ").
 * Caller must pass a buffer of at least 24 bytes. Returns true if synced and valid.
 */
bool formatUtcIso8601(char* outBuf, size_t bufLen);

} // namespace RetroGuardTime

#endif // RETROGUARD_TIME_SYNC_H
