# RetroGuard — UNO R4 WiFi Connectivity-Only Verification Sketch

This standalone sketch tests **only** Wi-Fi, IPv4 acquisition, TLS certificate verification, HTTPS connectivity to `https://retroguard-backend.onrender.com/api/v1/health`, and automatic Wi-Fi reconnection.

- **No** motor or relay GPIO pins are configured or activated.
- **No** sensors are read or simulated telemetry sent.
- **No** secrets are stored in git (`arduino_secrets.h` is excluded by `.gitignore`).

## Required Libraries
- **Board Package:** `Arduino UNO R4 Boards` (`arduino:renesas_uno` — already includes `WiFiS3` and `WiFiSSLClient`).
- **Additional Library Manager installs needed for this connectivity sketch:** **None** (0 third-party libraries required).

## Quick Setup in Arduino IDE 2.x
1. Open `firmware/connectivity_test/connectivity_test.ino` in Arduino IDE.
2. Create a new tab (`...` → **New Tab**) named `arduino_secrets.h` and paste the contents of `arduino_secrets.example.h` with your **2.4 GHz** Wi-Fi SSID and password.
3. Select **Tools → Board → Arduino UNO R4 Boards → Arduino UNO R4 WiFi** and your board's COM port.
4. Open **Serial Monitor** at **115200 baud**, then click **Upload**.
