# RetroGuard — Arduino UNO R4 WiFi Hardware Compatibility Checklist

> **Phase 9A Status:** The confirmed microcontroller is **Arduino UNO R4 WiFi** (Renesas RA4M1 + ESP32-S3 Wi-Fi co-processor). Physical hardware is currently with the hardware teammate and **has not been wired or electrically verified yet**. Do **NOT** connect power or generate final wiring diagrams until every missing specification below is confirmed under instructor supervision.

---

## 1. Confirmed Microcontroller Profile

| Parameter | Arduino UNO R4 WiFi Specification | RetroGuard Impact |
| --- | --- | --- |
| Primary MCU | Renesas RA4M1 (Arm Cortex-M4, 5 V GPIO) | `RTC` hardware clock keeps UTC epoch offline once NTP synced |
| Wi-Fi Co-Processor | Espressif ESP32-S3 via `WiFiS3` & `WiFiSSLClient` | Direct HTTPS (`443`) telemetry to `retroguard-backend.onrender.com`; **no laptop bridge needed** |
| Built-in Root CA Store | `cacrt_all.pem` embedded in ESP32-S3 firmware | Includes **Google Trust Services (GTS Root)** matching Render's TLS chain; run Arduino IDE `Tools > Firmware Updater` before deployment |
| I2C Bus 0 (`Wire`) | Pins `A4` (SDA) / `A5` (SCL) — **5 V logic** | Only connect 5 V-tolerant modules or modules with onboard level shifters |
| I2C Bus 1 (`Wire1`) | Onboard Qwiic / STEMMA QT connector — **strictly 3.3 V** | Ideal for 3.3 V Qwiic sensors; must explicitly pass `&Wire1` to sensor `.begin()` calls |
| Excluded Sensors | **No PIR sensors** | RetroGuard monitors electrical/thermal/mechanical appliance health, not room occupancy |

---

## 2. Planned Component Compatibility & Missing Specifications

| Component | Planned Role | Compatibility Considerations for UNO R4 WiFi | Missing Specifications Required Before Phase 9B |
| --- | --- | --- | --- |
| **INA219** Breakout | DC Bus Voltage (`V`) & Current (`A`) | Rated strictly for **DC low-voltage buses (0–26 V DC max)**. Never connect to AC mains. Standard `0.1 Ω` shunt supports up to `±3.2 A`. Default I2C address `0x40`. Verify 5 V I2C tolerance (`Wire`) vs 3.3 V Qwiic (`Wire1`). | Exact breakout vendor/model, shunt resistor value (`R100` vs custom), whether motor supply stays <= 26 V DC, I2C address pin configuration, and high-side wiring polarity. |
| **MPU6050** Breakout | Dynamic RMS Vibration (`g`) | Native MPU6050 silicon is **3.3 V I2C**. Raw GY-521 modules with 5 V `VCC` regulator may still pull SDA/SCL only to `3.3 V` or lack bidirectional level shifters. Default I2C `0x68` (`0x69` if `AD0=HIGH`). Must filter out static `1 g` gravity (`computeDynamicRmsG()`). | Exact module (GY-521 vs STEMMA QT), confirmed logic-level safety on `Wire` vs `Wire1`, rigid motor mounting location, and configured full-scale range (`±2 g` / `±4 g`). |
| **Temperature Sensor** | Appliance / Motor Surface Temperature (`°C`) | Unspecified interface! Could be Digital OneWire (`DS18B20`), Analog Thermistor (`NTC` + divider), Analog IC (`LM35`/`TMP36`), or `DHT11/DHT22`. Analog sensors read relative to UNO R4 `ADC` reference. | **Exact sensor part number**, supply voltage (`3.3 V` vs `5 V`), target GPIO/ADC pin, pull-up resistor (`4.7 kΩ` for DS18B20 or divider resistor for NTC), and thermal contact safety near motor casing. |
| **OLED Display** | Local On-Node Status Readout | I2C (`0x3C` or `0x3D`), typically **128×64** or **128×32**, controller **SSD1306** vs **SH1106**. Multiple I2C devices sharing `Wire` or `Wire1` must not stack excessive parallel pull-up resistors. | Driver IC (`SSD1306` vs `SH1106`), resolution, confirmed `VCC` rating (`3.3 V` vs `5 V`), I2C address (`0x3C`/`0x3D`), and bus assignment (`Wire` vs `Wire1`). |
| **Relay Module** | Demonstration Load Isolation / Status Sense | **Physical relay switching remains DISABLED (`RETROGUARD_PHYSICAL_RELAY_CONTROL_ENABLED = 0`).** Relay coil draw (`70–90 mA`) must NOT overload microcontroller GPIO directly; requires transistor/optocoupler driver and separate flyback protection. | Optocoupler isolation support, trigger polarity (Active-LOW vs Active-HIGH), DC contact rating, auxiliary read-only sense pin availability, and bench safety sign-off. |
| **Low-Voltage DC Motor** | College Demonstration Load | Safe low-voltage DC demonstration motor (NOT household AC appliance). Requires flyback diode across motor terminals to suppress inductive spikes from corrupting I2C/Wi-Fi. | Nominal voltage (`5 V` / `6 V` / `12 V DC`), no-load current, stall current, external DC bench/battery power source specs, and common-ground layout. |

---

## 3. Planned Phase 9B Modular Sensor Test Sketches

Once the hardware teammate fills in every missing cell above, individual isolated sensor verification sketches will be created before assembling the combined firmware:

1. `test_i2c_scanner` — Scans both `Wire` (`A4/A5`) and `Wire1` (Qwiic) to confirm exact device addresses without bus lockups.
2. `test_ina219_dc_bench` — Verifies bus voltage (`V`) and load current (`A`) against a calibrated multimeter under low-voltage DC load.
3. `test_mpu6050_dynamic_rms` — Verifies resting dynamic RMS reads near `0.00–0.05 g` (confirming `1 g` gravity subtraction works across orientations) and increases measurably during controlled motor shaft rotation.
4. `test_temperature_probe` — Verifies ambient reading accuracy and open-circuit (`null`) detection when sensor is unplugged.
5. `test_oled_readonly` — Verifies local display rendering without Wi-Fi or I2C contention.

---

## 4. Mandatory Hardware Safety Rules

- **Low-Voltage DC Only:** Never connect RetroGuard demonstration breadboards, INA219 breakouts, or relays to `230 V` / `110 V` AC mains electricity.
- **No Remote Physical Switching:** Remote cloud relay commands are blocked at firmware compile time (`static_assert`), backend routes (`403 PHYSICAL_CONTROL_DISABLED`), and UI controls.
- **No Physical Fault Injection:** Do not stall motors to overheating, overvolt DC supplies past component ratings, or force electrical faults on live hardware. Abnormal fault testing stays strictly in the **Virtual Arduino Simulator (`Demo Mode`)**.
- **No Unattended Testing:** Bench power-on and sensor checkout must happen under college instructor supervision.
