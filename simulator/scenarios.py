"""Physics-inspired telemetry scenario generator for the Virtual Arduino Simulator.

All readings are software-generated demonstration values intended for low-voltage
DC motor prototyping. Vibration values represent dynamic RMS acceleration in g
(excluding static 1 g gravitational acceleration).
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
import math
import random
import uuid

ALL_SCENARIOS = (
    "normal",
    "overvoltage",
    "undervoltage",
    "overcurrent",
    "overheating",
    "abnormal_vibration",
    "multiple_abnormalities",
    "device_disconnection",
    "device_reconnection",
    "missing_sensor_data",
    "invalid_sensor_readings",
    "gradual_deterioration",
    "appliance_off",
)


@dataclass
class GeneratedFrame:
    """Result of generating one telemetry step."""

    should_transmit: bool
    scenario: str
    payload: dict | None
    note: str


@dataclass
class ScenarioEngine:
    """Stateful generator producing realistic, fluctuating DC motor telemetry."""

    device_id: str = "retroguard-demo-001"
    ambient_temp_c: float = 26.5
    current_temp_c: float = 29.2
    step_count: int = 0
    deterioration_step: int = 0
    _last_scenario: str = "normal"
    rng: random.Random = field(default_factory=random.Random)

    def _move_temperature(self, target_temp_c: float, rate: float = 0.28) -> float:
        """Apply smooth thermal inertia toward a target temperature."""
        delta = (target_temp_c - self.current_temp_c) * rate
        jitter = self.rng.uniform(-0.08, 0.08)
        self.current_temp_c = round(self.current_temp_c + delta + jitter, 2)
        return self.current_temp_c

    def generate(
        self,
        scenario: str = "normal",
        relay_status: str = "ON",
        overrides: dict | None = None,
        simulate_offline: bool = False,
        timestamp: datetime | None = None,
    ) -> GeneratedFrame:
        """Generate the next telemetry JSON payload for the active scenario."""
        scenario = (scenario or "normal").strip().lower()
        if scenario not in ALL_SCENARIOS:
            scenario = "normal"

        if scenario != self._last_scenario:
            if scenario == "gradual_deterioration":
                self.deterioration_step = 0
            self._last_scenario = scenario

        self.step_count += 1
        ts = (timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc)
        ts_str = ts.isoformat().replace("+00:00", "Z")
        sample_id = f"sim-{self.device_id}-{int(ts.timestamp() * 1000)}-{uuid.uuid4().hex[:6]}"

        # Disconnection scenario stops transmission until reconnected
        if simulate_offline or scenario == "device_disconnection":
            return GeneratedFrame(
                should_transmit=False,
                scenario=scenario,
                payload=None,
                note="Simulated network/device disconnection: telemetry paused.",
            )

        relay = relay_status.upper() if relay_status else "ON"
        if scenario == "appliance_off":
            relay = "OFF"
        elif scenario == "device_reconnection" and relay not in {"ON", "OFF"}:
            relay = "ON"

        # Subtle natural oscillation so consecutive readings look realistic
        wave = math.sin(self.step_count * 0.65)
        wave2 = math.cos(self.step_count * 0.4)

        # Baseline normal operating values for 5V DC Motor Demo Unit
        voltage: float | None = 5.00 + 0.04 * wave + self.rng.uniform(-0.02, 0.02)
        if relay == "OFF":
            current: float | None = 0.0
            vibration: float | None = abs(0.002 + self.rng.uniform(-0.001, 0.002))
            target_temp = self.ambient_temp_c
        else:
            current = 0.26 + 0.02 * wave2 + self.rng.uniform(-0.01, 0.01)
            vibration = 0.075 + 0.012 * abs(wave) + self.rng.uniform(-0.006, 0.006)
            target_temp = 30.2 + 0.4 * wave2

        note = "Normal operating simulation."
        temperature: float | None = None
        temperature_set = False

        if scenario == "appliance_off":
            note = "Simulated appliance powered OFF via relay."

        elif scenario == "device_reconnection":
            relay = "ON"
            voltage = 5.02 + self.rng.uniform(-0.03, 0.03)
            current = 0.25 + self.rng.uniform(-0.01, 0.01)
            vibration = 0.07 + self.rng.uniform(-0.005, 0.005)
            target_temp = 29.8
            note = "Device reconnected and transmitting nominal telemetry."

        elif scenario == "overvoltage":
            voltage = 5.95 + 0.12 * wave + self.rng.uniform(-0.05, 0.05)
            if relay == "ON":
                current = 0.34 + 0.02 * wave2 + self.rng.uniform(-0.01, 0.01)
                vibration = 0.10 + self.rng.uniform(-0.01, 0.01)
                target_temp = 35.5
            note = "Simulated overvoltage above 5.6 V demonstration threshold."

        elif scenario == "undervoltage":
            voltage = 3.85 + 0.09 * wave + self.rng.uniform(-0.04, 0.04)
            if relay == "ON":
                current = 0.21 + 0.015 * wave2 + self.rng.uniform(-0.01, 0.01)
                vibration = 0.065 + self.rng.uniform(-0.008, 0.008)
                target_temp = 28.8
            note = "Simulated undervoltage below 4.3 V demonstration threshold."

        elif scenario == "overcurrent":
            voltage = 4.86 + 0.04 * wave + self.rng.uniform(-0.02, 0.02)
            if relay == "ON":
                current = 1.05 + 0.08 * wave2 + self.rng.uniform(-0.03, 0.03)
                vibration = 0.19 + 0.02 * abs(wave) + self.rng.uniform(-0.01, 0.01)
                target_temp = 41.5
            note = "Simulated mechanical overload / overcurrent above 0.85 A."

        elif scenario == "overheating":
            target_temp = 53.5 + 1.2 * wave
            if relay == "ON":
                current = 0.36 + 0.02 * wave2
                vibration = 0.11 + self.rng.uniform(-0.01, 0.01)
            # Ramp faster so thermal escalation is clearly observable in demos
            temperature = self._move_temperature(target_temp, rate=0.45)
            temperature_set = True
            note = "Simulated gradual thermal escalation above 45.0 °C."

        elif scenario == "abnormal_vibration":
            if relay == "ON":
                vibration = 0.56 + 0.07 * abs(wave) + self.rng.uniform(-0.02, 0.02)
                current = 0.33 + 0.02 * wave2
                target_temp = 34.0
            note = "Simulated elevated dynamic RMS vibration above 0.50 g."

        elif scenario == "multiple_abnormalities":
            voltage = 6.02 + 0.10 * wave + self.rng.uniform(-0.04, 0.04)
            if relay == "ON":
                current = 1.12 + 0.06 * wave2
                vibration = 0.61 + 0.06 * abs(wave)
            target_temp = 54.0
            temperature = self._move_temperature(target_temp, rate=0.48)
            temperature_set = True
            note = "Simulated simultaneous overvoltage, overcurrent, overheating, and vibration."

        elif scenario == "gradual_deterioration":
            self.deterioration_step += 1
            progress = min(1.0, self.deterioration_step / 12.0)
            voltage = 5.00 - 0.10 * progress + self.rng.uniform(-0.03, 0.03)
            if relay == "ON":
                current = 0.28 + 0.72 * progress + self.rng.uniform(-0.015, 0.015)
                vibration = 0.08 + 0.52 * progress + self.rng.uniform(-0.01, 0.01)
            target_temp = 30.0 + 23.0 * progress
            temperature = self._move_temperature(target_temp, rate=0.35)
            temperature_set = True
            note = f"Simulated gradual appliance deterioration (stage {int(progress * 100)}%)."

        elif scenario == "missing_sensor_data":
            # Rotate which sensor channel reports missing/null
            channel_idx = self.step_count % 3
            if channel_idx == 0:
                temperature = None
                temperature_set = True
                note = "Simulated missing temperature sensor channel (null)."
            elif channel_idx == 1:
                vibration = None
                note = "Simulated missing vibration sensor channel (null)."
            else:
                current = None
                note = "Simulated missing current sensor channel (null)."

        elif scenario == "invalid_sensor_readings":
            # Deliberately emit out-of-range corrupted readings to test backend validation
            corrupt_idx = self.step_count % 3
            if corrupt_idx == 0:
                voltage = -12.5
                note = "Simulated invalid negative voltage sensor reading (-12.5 V)."
            elif corrupt_idx == 1:
                temperature = 350.0
                temperature_set = True
                note = "Simulated invalid out-of-range temperature reading (350.0 °C)."
            else:
                vibration = -2.4
                note = "Simulated invalid negative vibration reading (-2.4 g)."

        if not temperature_set:
            temperature = self._move_temperature(target_temp)

        # Apply manual UI slider overrides (when provided)
        if overrides:
            if "voltage" in overrides and overrides["voltage"] is not None:
                voltage = float(overrides["voltage"])
            if "current" in overrides and overrides["current"] is not None:
                current = float(overrides["current"])
            if "temperature" in overrides and overrides["temperature"] is not None:
                self.current_temp_c = float(overrides["temperature"])
                temperature = self.current_temp_c
            if "vibration" in overrides and overrides["vibration"] is not None:
                vibration = float(overrides["vibration"])

        payload = {
            "device_id": self.device_id,
            "sample_id": sample_id,
            "source": "simulator",
            "timestamp": ts_str,
            "voltage": round(voltage, 3) if voltage is not None else None,
            "current": round(current, 3) if current is not None else None,
            "temperature": round(temperature, 2) if temperature is not None else None,
            "vibration": round(vibration, 3) if vibration is not None else None,
            "relay_status": relay,
            "scenario": scenario,
        }

        return GeneratedFrame(
            should_transmit=True,
            scenario=scenario,
            payload=payload,
            note=note,
        )
