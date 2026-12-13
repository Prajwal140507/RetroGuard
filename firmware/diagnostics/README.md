# RetroGuard — Phase 9C Read-Only Sensor Diagnostics

Execute these sketches **one at a time** under instructor supervision before assembling cloud hardware telemetry. Physical relay switching on pin `D5` remains **disabled** in all 5 sketches.

| Order | Sketch | Target Bus / Pin | Required Libraries |
| --- | --- | --- | --- |
| 1 | `01_ina219_test/01_ina219_test.ino` | `Wire` (`A4/A5`, `0x40`) | `Wire` (built-in), `Adafruit INA219` (`1.2.3`) |
| 2 | `02_mpu6050_wire1_test/02_mpu6050_wire1_test.ino` | `Wire1` (Qwiic, `0x68`) + scan `Wire` | `Wire` (built-in only — zero 3rd-party dependencies) |
| 3 | `03_ds18b20_d2_test/03_ds18b20_d2_test.ino` | Digital `D2` (`OneWire`) | `OneWire`, `DallasTemperature` |
| 4 | `04_oled_ssd1306_test/04_oled_ssd1306_test.ino` | `Wire` (`A4/A5`, `0x3C`) | `Wire` (built-in), `Adafruit GFX Library`, `Adafruit SSD1306` |
| 5 | `05_combined_readonly_monitor/05_combined_readonly_monitor.ino` | All buses (`1000 ms` read / `2500 ms` OLED) | All libraries above |
