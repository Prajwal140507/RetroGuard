"""RetroGuard Virtual Arduino Simulator.

Emulates an IoT-enabled Arduino UNO R4 telemetry source over HTTP REST APIs
using the exact JSON contract expected from future physical hardware.
No physical Arduino, COM port, sensors, or motor are required.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import logging
import signal
import sys
import time
from typing import Any
import requests

from simulator.config import SimulatorConfig
from simulator.scenarios import ALL_SCENARIOS, ScenarioEngine

logger = logging.getLogger("retroguard.virtual_arduino")


def configure_logging(level: int = logging.INFO) -> None:
    handler = logging.StreamHandler()
    formatter = logging.Formatter(
        "%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    handler.setFormatter(formatter)
    logger.handlers.clear()
    logger.addHandler(handler)
    logger.setLevel(level)


@dataclass
class SimulatorStats:
    """Counters for simulator communication health and summary reporting."""

    frames_generated: int = 0
    accepted: int = 0
    rejected_invalid: int = 0
    duplicates_ignored: int = 0
    skipped_offline: int = 0
    network_errors: int = 0
    consecutive_failures: int = 0


@dataclass
class VirtualArduinoClient:
    """HTTP-based virtual IoT device communicating with RetroGuard Flask backend."""

    config: SimulatorConfig = field(default_factory=SimulatorConfig)
    scenario: str = "normal"
    relay_status: str = "ON"
    mode: str = "auto"  # "auto" starts transmitting immediately; "managed" waits for backend start
    sync_with_backend: bool = True
    session: requests.Session = field(default_factory=requests.Session)

    def __post_init__(self) -> None:
        self.engine = ScenarioEngine(device_id=self.config.device_id)
        self.stats = SimulatorStats()
        self.interval_seconds: float = self.config.interval_seconds
        self.simulate_offline: bool = False
        self.overrides: dict[str, float] | None = None
        self._stop_requested: bool = False
        self._saw_backend_running: bool = False
        self._paused_by_backend: bool = False
        self._has_synced_once: bool = False
        self._pending_immediate_tx: bool = False

    def request_stop(self) -> None:
        self._stop_requested = True

    def close(self) -> None:
        self.session.close()

    def wake_backend(self) -> bool:
        """Probe /api/v1/health at startup so sleeping Render free-tier services wake cleanly."""
        is_cloud = self.config.backend_url.startswith("https://")
        wake_timeout = 65.0 if is_cloud else self.config.request_timeout_seconds
        if is_cloud:
            logger.info("Checking cloud backend health (Render free tier cold-start may take up to 60 s)...")
        try:
            resp = self.session.get(self.config.health_url, timeout=wake_timeout)
            if resp.status_code == 200:
                logger.info("Backend ready at %s (HTTP 200).", self.config.backend_url)
                return True
            logger.warning("Backend health check returned HTTP %s.", resp.status_code)
            return False
        except requests.RequestException as exc:
            logger.warning("Initial backend wake check failed (%s); telemetry retry loop will keep trying.", exc)
            return False

    def _apply_backend_state(self, data: dict[str, Any] | None) -> bool:
        """Apply backend SimulatorState payload and return True if an actionable control state changed."""
        if not isinstance(data, dict) or not data:
            return False

        prev_signature = (
            self.scenario,
            self.relay_status,
            self.simulate_offline,
            self.overrides,
            self._paused_by_backend,
        )

        self.scenario = data.get("scenario", self.scenario)
        self.relay_status = data.get("relay_status", self.relay_status)
        self.interval_seconds = float(data.get("interval_seconds", self.interval_seconds))
        self.simulate_offline = bool(data.get("simulate_offline", False))
        self.overrides = data.get("overrides") or None

        backend_running = bool(data.get("is_running", False))
        if backend_running:
            self._saw_backend_running = True
            self._paused_by_backend = False
        elif self.mode == "managed":
            self._paused_by_backend = True
        elif self._saw_backend_running and not backend_running:
            # Backend transitioned from running -> stopped via /simulator/stop
            self._paused_by_backend = True

        new_signature = (
            self.scenario,
            self.relay_status,
            self.simulate_offline,
            self.overrides,
            self._paused_by_backend,
        )
        was_synced = self._has_synced_once
        self._has_synced_once = True
        return was_synced and (new_signature != prev_signature)

    def sync_state(self) -> dict[str, Any] | None:
        """Fetch simulator state from the backend without failing on transient outages."""
        if not self.sync_with_backend:
            return None
        try:
            resp = self.session.get(
                self.config.state_url,
                params={"device_id": self.config.device_id},
                headers={"X-Device-Key": self.config.device_ingest_key},
                timeout=self.config.request_timeout_seconds,
            )
            if resp.status_code != 200:
                logger.warning("State sync returned HTTP %s", resp.status_code)
                return None
            data = resp.json().get("simulator", {})
            if self._apply_backend_state(data):
                self._pending_immediate_tx = True
            return data
        except requests.RequestException as exc:
            logger.warning("Backend state sync unavailable (%s); continuing with local state.", exc)
            return None

    def send_payload_with_retry(self, payload: dict[str, Any]) -> tuple[str, int | None, dict[str, Any] | None]:
        """Transmit a telemetry payload using the same sample_id across bounded retries."""
        headers = {
            "Content-Type": "application/json",
            "X-Device-Key": self.config.device_ingest_key,
        }
        max_attempts = max(1, self.config.max_retries)

        for attempt in range(1, max_attempts + 1):
            try:
                resp = self.session.post(
                    self.config.telemetry_url,
                    json=payload,
                    headers=headers,
                    timeout=self.config.request_timeout_seconds,
                )
                body = resp.json() if resp.content else {}

                if resp.status_code == 201:
                    self.stats.accepted += 1
                    self.stats.consecutive_failures = 0
                    return "accepted", 201, body

                if resp.status_code == 409 and body.get("duplicate"):
                    self.stats.duplicates_ignored += 1
                    self.stats.consecutive_failures = 0
                    logger.info("Duplicate sample_id '%s' safely ignored by backend (409).", payload["sample_id"])
                    return "duplicate", 409, body

                if resp.status_code == 422:
                    self.stats.rejected_invalid += 1
                    self.stats.consecutive_failures = 0
                    logger.info(
                        "Invalid-reading frame '%s' recorded by backend diagnostic validation (422): %s",
                        payload["sample_id"],
                        body.get("message"),
                    )
                    return "rejected_invalid", 422, body

                if resp.status_code in {400, 401, 403}:
                    self.stats.network_errors += 1
                    logger.error(
                        "Telemetry rejected with HTTP %s (%s): %s",
                        resp.status_code,
                        body.get("error"),
                        body.get("message"),
                    )
                    return "client_error", resp.status_code, body

                # 5xx or 429 transient server error -> retry with bounded backoff
                logger.warning(
                    "Transient HTTP %s on attempt %d/%d for sample '%s'.",
                    resp.status_code,
                    attempt,
                    max_attempts,
                    payload["sample_id"],
                )
            except requests.RequestException as exc:
                self.stats.network_errors += 1
                self.stats.consecutive_failures += 1
                logger.warning(
                    "Connection error on attempt %d/%d (%s).",
                    attempt,
                    max_attempts,
                    exc,
                )

            if attempt < max_attempts and not self._stop_requested:
                delay = min(self.config.max_reconnect_backoff_seconds, 0.5 * (2 ** (attempt - 1)))
                time.sleep(delay)

        return "unreachable", None, None

    def run_once(self, *, skip_sync: bool = False) -> dict[str, Any]:
        """Execute one sync -> generate -> transmit cycle and return structured result."""
        if not skip_sync:
            self.sync_state()

        if self._paused_by_backend:
            logger.info("Simulator paused by backend control (mode=%s, scenario=%s).", self.mode, self.scenario)
            return {"status": "paused", "scenario": self.scenario}

        frame = self.engine.generate(
            scenario=self.scenario,
            relay_status=self.relay_status,
            overrides=self.overrides,
            simulate_offline=self.simulate_offline,
        )
        self.stats.frames_generated += 1

        if not frame.should_transmit or frame.payload is None:
            self.stats.skipped_offline += 1
            logger.info("OFFLINE/DISCONNECTED (%s): %s", frame.scenario, frame.note)
            return {"status": "offline_skipped", "scenario": frame.scenario, "note": frame.note}

        outcome, status_code, body = self.send_payload_with_retry(frame.payload)
        if outcome in {"accepted", "rejected_invalid"}:
            if isinstance(body, dict) and body.get("simulator"):
                if self._apply_backend_state(body.get("simulator")):
                    self._pending_immediate_tx = True
            p = frame.payload
            logger.info(
                "[%s] sample=%s V=%s A=%s T=%s°C Vib=%sg Relay=%s -> HTTP %s",
                frame.scenario,
                p["sample_id"],
                p["voltage"],
                p["current"],
                p["temperature"],
                p["vibration"],
                p["relay_status"],
                status_code,
            )
        return {
            "status": outcome,
            "http_status": status_code,
            "scenario": frame.scenario,
            "payload": frame.payload,
            "response": body,
        }

    def _wait_with_command_sync(self, total_wait_seconds: float) -> bool:
        """Sleep up to total_wait_seconds, checking backend commands early and waking on changes.

        Returns True if state was just synchronized at the end of the wait.
        """
        if not self.sync_with_backend:
            time.sleep(max(0.2, total_wait_seconds))
            return False

        poll_step = max(0.2, float(self.config.command_poll_interval_seconds))
        deadline = time.monotonic() + max(0.2, total_wait_seconds)
        did_sync = False
        while not self._stop_requested:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return did_sync
            time.sleep(min(poll_step, remaining))
            if self._stop_requested:
                return did_sync
            did_sync = self.sync_state() is not None
            if self._pending_immediate_tx:
                return True
        return did_sync

    def run_loop(self, max_iterations: int | None = None) -> SimulatorStats:
        """Continuously transmit telemetry until stopped or max_iterations reached."""
        logger.info(
            "Starting RetroGuard Virtual Arduino Simulator (device=%s, backend=%s, mode=%s, key=***)",
            self.config.device_id,
            self.config.backend_url,
            self.mode,
        )
        self.wake_backend()
        iteration = 0
        synced_during_wait = False
        try:
            while not self._stop_requested:
                if max_iterations is not None and iteration >= max_iterations:
                    break
                iteration += 1
                use_cached_sync = self._pending_immediate_tx or synced_during_wait
                self._pending_immediate_tx = False
                synced_during_wait = False
                result = self.run_once(skip_sync=use_cached_sync)

                if self._stop_requested or (max_iterations is not None and iteration >= max_iterations):
                    break

                if result.get("status") == "unreachable":
                    backoff = min(
                        self.config.max_reconnect_backoff_seconds,
                        max(self.interval_seconds, 2.0 * min(self.stats.consecutive_failures, 5)),
                    )
                    logger.warning("Backend unreachable; waiting %.1f s before reconnect attempt.", backoff)
                    time.sleep(backoff)
                elif self._pending_immediate_tx:
                    # Command changed while telemetry POST was in flight -> emit updated frame immediately
                    synced_during_wait = True
                    continue
                elif result.get("status") == "paused":
                    synced_during_wait = self._wait_with_command_sync(
                        min(self.interval_seconds, self.config.command_poll_interval_seconds)
                    )
                else:
                    synced_during_wait = self._wait_with_command_sync(self.interval_seconds)
        finally:
            self.close()
            logger.info(
                "Simulator stopped. Summary: generated=%d accepted=%d invalid=%d duplicates=%d offline_skipped=%d network_errors=%d",
                self.stats.frames_generated,
                self.stats.accepted,
                self.stats.rejected_invalid,
                self.stats.duplicates_ignored,
                self.stats.skipped_offline,
                self.stats.network_errors,
            )
        return self.stats


def _build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="RetroGuard Virtual Arduino Simulator")
    parser.add_argument("--env-file", default=None, help="Optional env file path (e.g. .env.cloud) to isolate cloud settings from .env")
    parser.add_argument("--url", default=None, help="Backend base URL (default from SIMULATOR_BACKEND_URL or http://127.0.0.1:5000)")
    parser.add_argument("--device-id", default=None, help="Device ID (default retroguard-demo-001)")
    parser.add_argument("--interval", type=float, default=None, help="Transmission interval in seconds (default 2.0)")
    parser.add_argument("--scenario", choices=ALL_SCENARIOS, default="normal", help="Initial simulation scenario")
    parser.add_argument("--relay", choices=["ON", "OFF"], default="ON", help="Initial simulated relay state")
    parser.add_argument("--mode", choices=["auto", "managed"], default="auto", help="'auto' streams immediately; 'managed' waits for /simulator/start")
    parser.add_argument("--no-sync", action="store_true", help="Disable polling /api/v1/simulator/state")
    parser.add_argument("--count", type=int, default=None, help="Stop after N cycles (useful for verification)")
    return parser


def main() -> int:
    configure_logging()
    args = _build_arg_parser().parse_args()
    base = SimulatorConfig.from_env(args.env_file)
    cfg = SimulatorConfig(
        backend_url=(args.url or base.backend_url).rstrip("/"),
        device_id=args.device_id or base.device_id,
        device_ingest_key=base.device_ingest_key,
        interval_seconds=args.interval if args.interval is not None else base.interval_seconds,
        request_timeout_seconds=base.request_timeout_seconds,
        max_retries=base.max_retries,
        max_reconnect_backoff_seconds=base.max_reconnect_backoff_seconds,
        sync_with_backend=not args.no_sync,
    )

    client = VirtualArduinoClient(
        config=cfg,
        scenario=args.scenario,
        relay_status=args.relay,
        mode=args.mode,
        sync_with_backend=not args.no_sync,
    )

    def _handle_signal(signum, _frame):
        logger.info("Received signal %s; shutting down Virtual Arduino cleanly...", signum)
        client.request_stop()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    client.run_loop(max_iterations=args.count)
    return 0


if __name__ == "__main__":
    sys.exit(main())
