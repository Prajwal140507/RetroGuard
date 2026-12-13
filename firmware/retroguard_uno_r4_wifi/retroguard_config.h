#ifndef RETROGUARD_CONFIG_H
#define RETROGUARD_CONFIG_H

/*
 * RetroGuard Hardware Configuration (Non-Secret)
 * Confirmed Target Board: Arduino UNO R4 WiFi (Renesas RA4M1 + ESP32-S3 WiFiS3)
 * Note: UNO R4 Minima lacks onboard Wi-Fi and requires an external gateway instead.
 */

// --- Cloud Backend Endpoint (HTTPS) ---
#define RETROGUARD_API_HOST            "retroguard-backend.onrender.com"
#define RETROGUARD_API_PORT            443
#define RETROGUARD_TELEMETRY_PATH      "/api/v1/telemetry"
#define RETROGUARD_HEALTH_PATH         "/api/v1/health"

// --- Device Identity (Isolated from Demo 'retroguard-demo-001') ---
#define RETROGUARD_DEVICE_ID           "retroguard-hw-001"
#define RETROGUARD_DATA_SOURCE         "hardware"

// --- Timing & Retry Configuration ---
#define RETROGUARD_TX_INTERVAL_MS      2500UL   // Recommended: 2000-5000 ms (backend limit 120 req/min)
#define RETROGUARD_HTTP_TIMEOUT_MS     15000UL
#define RETROGUARD_WAKE_TIMEOUT_MS     65000UL  // Render Free tier cold-start wake tolerance
#define RETROGUARD_MAX_RETRIES         3
#define RETROGUARD_RETRY_BASE_MS       1000UL
#define RETROGUARD_WIFI_BACKOFF_MAX_MS 30000UL
#define RETROGUARD_NTP_RESYNC_MS       21600000UL // 6 hours

// --- Mandatory Safety Architecture Locks ---
// Remote/cloud relay actuation MUST remain disabled during all initial software/hardware phases.
#define RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED 0

// --- Sensor Enablement Flags (0 = Unverified / Safe Null Stub until Phase 9B Spec Confirmation) ---
#define RETROGUARD_ENABLE_INA219       0
#define RETROGUARD_ENABLE_MPU6050      0
#define RETROGUARD_ENABLE_TEMPERATURE  0
#define RETROGUARD_ENABLE_OLED         0
#define RETROGUARD_ENABLE_RELAY_SENSE  0

// --- Physical Validation Bounds (Aligned with backend/app/validation/telemetry_schema.py) ---
#define RETROGUARD_MIN_VOLTAGE_V       0.0f
#define RETROGUARD_MAX_VOLTAGE_V       500.0f
#define RETROGUARD_MIN_CURRENT_A       0.0f
#define RETROGUARD_MAX_CURRENT_A       100.0f
#define RETROGUARD_MIN_TEMP_C          -40.0f
#define RETROGUARD_MAX_TEMP_C          200.0f
#define RETROGUARD_MIN_VIBRATION_G     0.0f
#define RETROGUARD_MAX_VIBRATION_G     20.0f

#endif // RETROGUARD_CONFIG_H
