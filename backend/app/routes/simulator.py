"""Virtual Arduino Simulator orchestration & command audit routes (simulator-only)."""

import json
from flask import Blueprint, current_app, jsonify, request

from app.extensions import db, limiter
from app.models import Device, SimulatorCommandHistory, SimulatorState, ensure_utc
from app.services.auth_service import require_device_or_operator_read, require_operator_auth, require_read_auth
from app.services.telemetry_service import get_or_create_device_and_settings

simulator_bp = Blueprint("simulator", __name__, url_prefix="/api/v1/simulator")

SUPPORTED_SCENARIOS = {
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
}


def _is_hardware_device(device_id: str) -> bool:
    lowered = device_id.strip().lower()
    if lowered.startswith("retroguard-hw") or "-hw-" in lowered or lowered.endswith("-hw") or "hardware" in lowered:
        return True
    dev = db.session.get(Device, device_id)
    return dev is not None and (dev.source_type != "simulator" or not dev.is_demo)


def _hardware_isolation_response(device_id: str):
    return (
        jsonify(
            {
                "error": "SIMULATOR_HARDWARE_ISOLATION",
                "device_id": device_id,
                "message": "Simulator endpoints are restricted to demo devices and cannot inspect or modify hardware devices.",
            }
        ),
        403,
    )


def _get_or_create_sim_state(device_id: str) -> SimulatorState:
    get_or_create_device_and_settings(device_id=device_id, source="simulator")
    state = SimulatorState.query.filter_by(device_id=device_id).first()
    if state is None:
        state = SimulatorState(
            device_id=device_id,
            is_running=False,
            scenario="normal",
            relay_status="ON",
            interval_seconds=2.0,
            simulate_offline=False,
        )
        db.session.add(state)
        db.session.flush()
    return state


def _serialize_sim_state(state: SimulatorState) -> dict:
    return {
        "device_id": state.device_id,
        "is_running": state.is_running,
        "scenario": state.scenario,
        "relay_status": state.relay_status,
        "interval_seconds": state.interval_seconds,
        "simulate_offline": state.simulate_offline,
        "overrides": json.loads(state.overrides_json) if state.overrides_json else {},
        "target_mode": "simulator",
        "updated_at": ensure_utc(state.updated_at).isoformat(),
    }


def _record_command(device_id: str, command_type: str, payload: dict, note: str) -> SimulatorCommandHistory:
    cmd = SimulatorCommandHistory(
        device_id=device_id,
        command_type=command_type,
        payload_json=json.dumps(payload),
        status="applied",
        target_mode="simulator",
        note=note,
    )
    db.session.add(cmd)
    return cmd


@simulator_bp.get("/state")
@require_device_or_operator_read
@limiter.limit("360 per minute")
def get_simulator_state():
    """Return persisted simulator state and supported scenarios without unnecessary DB writes."""
    device_id = request.args.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])
    if _is_hardware_device(device_id):
        return _hardware_isolation_response(device_id)
    state = SimulatorState.query.filter_by(device_id=device_id).first()
    if state is None:
        state = _get_or_create_sim_state(device_id)
        db.session.commit()
    return (
        jsonify(
            {
                "simulator": _serialize_sim_state(state),
                "supported_scenarios": sorted(SUPPORTED_SCENARIOS),
            }
        ),
        200,
    )


@simulator_bp.get("/commands")
@require_read_auth
def get_simulator_commands():
    """Return simulator command audit trail for Screen 7 & Screen 9."""
    device_id = request.args.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])
    if _is_hardware_device(device_id):
        return _hardware_isolation_response(device_id)
    limit = min(max(int(request.args.get("limit", 50)), 1), 200)
    cmds = (
        SimulatorCommandHistory.query.filter_by(device_id=device_id)
        .order_by(SimulatorCommandHistory.issued_at.desc(), SimulatorCommandHistory.id.desc())
        .limit(limit)
        .all()
    )
    return jsonify({"commands": [c.to_dict() for c in cmds], "count": len(cmds)}), 200


@simulator_bp.post("/start")
@require_operator_auth
def start_simulator():
    """Mark simulator execution active and optionally update interval/scenario."""
    body = request.get_json(silent=True) or {}
    device_id = str(body.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])).strip()
    if _is_hardware_device(device_id):
        return _hardware_isolation_response(device_id)
    state = _get_or_create_sim_state(device_id)

    if "interval_seconds" in body:
        interval = float(body["interval_seconds"])
        if interval < 0.5 or interval > 60.0:
            return jsonify({"error": "VALIDATION_ERROR", "message": "interval_seconds must be 0.5-60."}), 400
        state.interval_seconds = interval

    state.is_running = True
    state.simulate_offline = False
    cmd = _record_command(device_id, "start", {"interval_seconds": state.interval_seconds}, "Virtual Arduino simulation started.")
    db.session.commit()
    return jsonify({"status": "started", "simulator": _serialize_sim_state(state), "command": cmd.to_dict()}), 200


@simulator_bp.post("/stop")
@require_operator_auth
def stop_simulator():
    """Stop Virtual Arduino simulation loop."""
    body = request.get_json(silent=True) or {}
    device_id = str(body.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])).strip()
    if _is_hardware_device(device_id):
        return _hardware_isolation_response(device_id)
    state = _get_or_create_sim_state(device_id)
    state.is_running = False
    cmd = _record_command(device_id, "stop", {}, "Virtual Arduino simulation stopped.")
    db.session.commit()
    return jsonify({"status": "stopped", "simulator": _serialize_sim_state(state), "command": cmd.to_dict()}), 200


@simulator_bp.post("/scenario")
@require_operator_auth
def set_simulator_scenario():
    """Switch the active simulation scenario."""
    body = request.get_json(silent=True) or {}
    device_id = str(body.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])).strip()
    if _is_hardware_device(device_id):
        return _hardware_isolation_response(device_id)
    scenario = str(body.get("scenario", "")).strip().lower()
    if scenario not in SUPPORTED_SCENARIOS:
        return (
            jsonify(
                {
                    "error": "VALIDATION_ERROR",
                    "message": f"Unsupported scenario '{scenario}'.",
                    "supported_scenarios": sorted(SUPPORTED_SCENARIOS),
                }
            ),
            400,
        )

    state = _get_or_create_sim_state(device_id)
    state.scenario = scenario
    if scenario == "device_disconnection":
        state.simulate_offline = True
    elif scenario == "device_reconnection":
        state.simulate_offline = False
        state.relay_status = "ON"
    elif scenario == "appliance_off":
        state.relay_status = "OFF"
        state.simulate_offline = False
    else:
        state.simulate_offline = False

    # Clear manual slider overrides when explicitly switching preset scenarios unless kept
    if not body.get("keep_overrides", False):
        state.overrides_json = None

    cmd = _record_command(
        device_id,
        "scenario",
        {"scenario": scenario},
        f"Simulator scenario switched to '{scenario}'.",
    )
    db.session.commit()
    return jsonify({"status": "updated", "simulator": _serialize_sim_state(state), "command": cmd.to_dict()}), 200


@simulator_bp.post("/control")
@require_operator_auth
def control_simulator():
    """Control simulated relay ON/OFF, transmission interval, or manual sensor overrides."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "VALIDATION_ERROR", "message": "JSON object required."}), 400

    if body.get("target") == "hardware":
        return (
            jsonify(
                {
                    "error": "PHYSICAL_CONTROL_DISABLED",
                    "message": "Simulator control endpoint cannot actuate physical hardware.",
                }
            ),
            403,
        )

    device_id = str(body.get("device_id", current_app.config["DEFAULT_DEVICE_ID"])).strip()
    if _is_hardware_device(device_id):
        return _hardware_isolation_response(device_id)
    state = _get_or_create_sim_state(device_id)

    if "relay_status" in body:
        relay = str(body["relay_status"]).strip().upper()
        if relay not in {"ON", "OFF"}:
            return jsonify({"error": "VALIDATION_ERROR", "message": "relay_status must be 'ON' or 'OFF'."}), 400
        state.relay_status = relay
        if relay == "OFF" and state.scenario == "normal":
            state.scenario = "appliance_off"
        elif relay == "ON" and state.scenario == "appliance_off":
            state.scenario = "normal"

    if "interval_seconds" in body:
        interval = float(body["interval_seconds"])
        if interval < 0.5 or interval > 60.0:
            return jsonify({"error": "VALIDATION_ERROR", "message": "interval_seconds must be 0.5-60."}), 400
        state.interval_seconds = interval

    if "simulate_offline" in body:
        state.simulate_offline = bool(body["simulate_offline"])

    if "overrides" in body:
        overrides = body["overrides"]
        if overrides is None:
            state.overrides_json = None
        elif isinstance(overrides, dict):
            allowed = {"voltage", "current", "temperature", "vibration"}
            cleaned = {k: float(v) for k, v in overrides.items() if k in allowed and v is not None}
            state.overrides_json = json.dumps(cleaned) if cleaned else None
        else:
            return jsonify({"error": "VALIDATION_ERROR", "message": "overrides must be an object or null."}), 400

    cmd = _record_command(
        device_id,
        "control",
        {k: v for k, v in body.items() if k != "device_id"},
        "Simulator demonstration parameters updated (simulator-only).",
    )
    db.session.commit()
    return jsonify({"status": "applied", "simulator": _serialize_sim_state(state), "command": cmd.to_dict()}), 200
