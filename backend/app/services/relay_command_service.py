"""Authenticated hardware relay command lifecycle (dry-run and future physical gating)."""

from datetime import timedelta
import uuid
from flask import current_app

from app.extensions import db
from app.models import Device, HardwareRelayCommand, ensure_utc, utc_now


def is_hardware_device_id(device_id: str) -> bool:
    """Return True if device_id belongs to a physical hardware device (not demo simulator)."""
    cleaned = device_id.strip()
    lowered = cleaned.lower()
    if lowered.startswith("retroguard-hw") or "-hw-" in lowered or lowered.endswith("-hw") or "hardware" in lowered:
        return True
    dev = db.session.get(Device, cleaned)
    return dev is not None and dev.source_type == "hardware" and not dev.is_demo


def expire_stale_hardware_commands(device_id: str) -> int:
    """Mark any pending/delivered commands whose TTL has elapsed as expired."""
    now = utc_now()
    stale = HardwareRelayCommand.query.filter(
        HardwareRelayCommand.device_id == device_id,
        HardwareRelayCommand.status.in_(["requested", "delivered"]),
        HardwareRelayCommand.expires_at <= now,
    ).all()
    for cmd in stale:
        cmd.status = "expired"
        if not cmd.ack_note:
            cmd.ack_note = "Command expired before device acknowledgement."
    if stale:
        db.session.flush()
    return len(stale)


def _enqueue_hardware_relay_command(
    *,
    device_id: str,
    desired_state: str,
    command_mode: str,
    requested_by: str,
    client_request_id: str | None = None,
    ttl_seconds: int = 20,
    emergency_stop: bool = False,
) -> tuple[dict, int]:
    """Shared helper to queue an authenticated dry-run or gated physical hardware command."""
    physical_enabled = bool(current_app.config.get("ALLOW_PHYSICAL_RELAY_CONTROL", False))
    if command_mode == "physical" and not physical_enabled:
        return (
            {
                "error": "PHYSICAL_CONTROL_DISABLED",
                "device_id": device_id.strip(),
                "message": (
                    "Remote physical relay control is disabled pending instructor safety verification. "
                    "Use /relay/dry-run for non-actuating hardware verification."
                ),
            },
            403,
        )

    cleaned_id = device_id.strip()
    if not is_hardware_device_id(cleaned_id):
        return (
            {
                "error": "SIMULATOR_HARDWARE_ISOLATION",
                "device_id": cleaned_id,
                "message": "Hardware relay commands cannot target demo simulator devices. Use /api/v1/simulator/control for Demo Mode.",
            },
            403,
        )

    device = db.session.get(Device, cleaned_id)
    if device is None:
        return ({"error": "NOT_FOUND", "message": f"Hardware device '{cleaned_id}' not found."}, 404)

    desired = "OFF" if emergency_stop else str(desired_state or "").strip().upper()
    if desired not in {"ON", "OFF"}:
        return (
            {
                "error": "VALIDATION_ERROR",
                "message": "desired_state must be 'ON' or 'OFF'.",
            },
            400,
        )

    try:
        ttl = int(ttl_seconds)
    except (TypeError, ValueError):
        return ({"error": "VALIDATION_ERROR", "message": "ttl_seconds must be an integer."}, 400)
    max_ttl = 30 if command_mode == "physical" else 60
    ttl = max(10, min(ttl, max_ttl))

    expire_stale_hardware_commands(cleaned_id)

    req_id = str(client_request_id).strip()[:64] if client_request_id else None
    if req_id:
        existing_req = HardwareRelayCommand.query.filter_by(
            device_id=cleaned_id,
            client_request_id=req_id,
        ).first()
        if existing_req is not None:
            db.session.commit()
            return (
                {
                    "status": existing_req.status,
                    "deduplicated": True,
                    "physical_relay_control_enabled": physical_enabled,
                    "command": existing_req.to_dict(),
                },
                200,
            )

    active = (
        HardwareRelayCommand.query.filter(
            HardwareRelayCommand.device_id == cleaned_id,
            HardwareRelayCommand.status.in_(["requested", "delivered"]),
        )
        .order_by(HardwareRelayCommand.issued_at.desc(), HardwareRelayCommand.id.desc())
        .all()
    )
    for item in active:
        if item.requested_state == desired and item.command_mode == command_mode and not emergency_stop:
            db.session.commit()
            return (
                {
                    "status": item.status,
                    "deduplicated": True,
                    "physical_relay_control_enabled": physical_enabled,
                    "command": item.to_dict(),
                },
                200,
            )
        item.status = "superseded"
        item.ack_note = (
            f"Superseded by emergency OFF request."
            if emergency_stop
            else f"Superseded by newer {desired} {command_mode} request."
        )

    now = utc_now()
    note = (
        "Queued EMERGENCY OFF physical command (awaiting UNO R4 WiFi)."
        if emergency_stop and command_mode == "physical"
        else f"Queued physical {desired} command (awaiting UNO R4 WiFi)."
        if command_mode == "physical"
        else "Queued dry-run command (D5 physical actuation disabled)."
    )
    cmd = HardwareRelayCommand(
        command_id=f"hwcmd-{uuid.uuid4().hex[:12]}",
        client_request_id=req_id,
        device_id=cleaned_id,
        requested_state=desired,
        command_mode=command_mode,
        status="requested",
        physical_actuation=False,
        physical_confirmed_state="UNKNOWN",
        requested_by=requested_by or "operator",
        ack_note=note,
        issued_at=now,
        expires_at=now + timedelta(seconds=ttl),
    )
    db.session.add(cmd)
    db.session.commit()

    return (
        {
            "status": "requested",
            "deduplicated": False,
            "physical_relay_control_enabled": physical_enabled,
            "command": cmd.to_dict(),
        },
        202,
    )


def enqueue_hardware_relay_dry_run(
    *,
    device_id: str,
    desired_state: str,
    requested_by: str,
    client_request_id: str | None = None,
    ttl_seconds: int = 20,
) -> tuple[dict, int]:
    """Queue a non-actuating dry-run command for a hardware device."""
    return _enqueue_hardware_relay_command(
        device_id=device_id,
        desired_state=desired_state,
        command_mode="dry_run",
        requested_by=requested_by,
        client_request_id=client_request_id,
        ttl_seconds=ttl_seconds,
    )


def enqueue_hardware_relay_physical_command(
    *,
    device_id: str,
    desired_state: str,
    requested_by: str,
    client_request_id: str | None = None,
    ttl_seconds: int = 15,
    emergency_stop: bool = False,
) -> tuple[dict, int]:
    """Queue a gated physical relay command (strictly requires ALLOW_PHYSICAL_RELAY_CONTROL=True)."""
    return _enqueue_hardware_relay_command(
        device_id=device_id,
        desired_state=desired_state,
        command_mode="physical",
        requested_by=requested_by,
        client_request_id=client_request_id,
        ttl_seconds=ttl_seconds,
        emergency_stop=emergency_stop,
    )


def checkout_pending_command_for_hardware(device_id: str) -> dict | None:
    """Fetch the newest active command for a hardware device and mark it delivered."""
    cleaned_id = device_id.strip()
    if not is_hardware_device_id(cleaned_id):
        return None

    expire_stale_hardware_commands(cleaned_id)
    cmd = (
        HardwareRelayCommand.query.filter(
            HardwareRelayCommand.device_id == cleaned_id,
            HardwareRelayCommand.status.in_(["requested", "delivered"]),
        )
        .order_by(HardwareRelayCommand.issued_at.desc(), HardwareRelayCommand.id.desc())
        .first()
    )
    if cmd is None:
        db.session.commit()
        return None

    now = utc_now()
    physical_enabled = bool(current_app.config.get("ALLOW_PHYSICAL_RELAY_CONTROL", False))
    if cmd.command_mode == "physical" and not physical_enabled:
        cmd.status = "rejected"
        cmd.ack_note = "Delivery blocked: physical relay control disabled."
        db.session.commit()
        return None

    if cmd.status == "requested":
        cmd.status = "delivered"
        cmd.delivered_at = now
        cmd.ack_note = (
            "Delivered to UNO R4 WiFi over HTTPS (physical control)."
            if cmd.command_mode == "physical"
            else "Delivered to UNO R4 WiFi over HTTPS (dry-run; D5 disabled)."
        )
    db.session.commit()

    remaining_s = max(0, int((ensure_utc(cmd.expires_at) - now).total_seconds()))
    return {
        "command_id": cmd.command_id,
        "requested_state": cmd.requested_state,
        "command_mode": cmd.command_mode,
        "physical_actuation": bool(cmd.command_mode == "physical" and physical_enabled),
        "expires_in_seconds": remaining_s,
        "issued_at": ensure_utc(cmd.issued_at).isoformat(),
    }


def acknowledge_hardware_relay_command(device_id: str, payload: object) -> tuple[dict, int]:
    """Record Arduino acknowledgement for a dry-run (or future confirmed) command."""
    cleaned_id = device_id.strip()
    if not is_hardware_device_id(cleaned_id):
        return (
            {
                "error": "SIMULATOR_HARDWARE_ISOLATION",
                "device_id": cleaned_id,
                "message": "Simulator devices cannot acknowledge hardware relay commands.",
            },
            403,
        )

    if not isinstance(payload, dict):
        return ({"error": "VALIDATION_ERROR", "message": "JSON object required."}, 400)

    command_id = str(payload.get("command_id", "")).strip()
    if not command_id:
        return ({"error": "VALIDATION_ERROR", "message": "command_id is required."}, 400)

    expire_stale_hardware_commands(cleaned_id)
    cmd = HardwareRelayCommand.query.filter_by(device_id=cleaned_id, command_id=command_id).first()
    if cmd is None:
        return ({"error": "NOT_FOUND", "message": f"Command '{command_id}' not found for '{cleaned_id}'."}, 404)

    if cmd.status == "expired":
        db.session.commit()
        return (
            {
                "error": "COMMAND_EXPIRED",
                "message": f"Command '{command_id}' expired past TTL and was rejected.",
                "command": cmd.to_dict(),
            },
            409,
        )
    if cmd.status == "superseded":
        db.session.commit()
        return (
            {
                "error": "COMMAND_SUPERSEDED",
                "message": f"Command '{command_id}' was superseded by a newer command.",
                "command": cmd.to_dict(),
            },
            409,
        )
    if cmd.status in {"acknowledged", "confirmed"}:
        db.session.commit()
        return (
            {
                "status": cmd.status,
                "already_acknowledged": True,
                "physical_relay_control_enabled": bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]),
                "command": cmd.to_dict(),
            },
            200,
        )

    ack_status = str(payload.get("status", "acknowledged")).strip().lower()
    if ack_status not in {"acknowledged", "rejected"}:
        return ({"error": "VALIDATION_ERROR", "message": "status must be 'acknowledged' or 'rejected'."}, 400)

    # Mandatory hardware safety invariant: while ALLOW_PHYSICAL_RELAY_CONTROL is False,
    # physical actuation is never marked true and confirmed physical relay stays UNKNOWN.
    physical_enabled = bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"])
    reported_physical = str(payload.get("physical_relay_state", "UNKNOWN")).strip().upper()
    if reported_physical not in {"ON", "OFF", "UNKNOWN"}:
        reported_physical = "UNKNOWN"

    now = utc_now()
    is_physical_cmd = physical_enabled and cmd.command_mode == "physical"
    cmd.acknowledged_at = now
    cmd.physical_actuation = bool(payload.get("physical_actuation", True)) if is_physical_cmd else False
    cmd.physical_confirmed_state = reported_physical if is_physical_cmd else "UNKNOWN"
    if is_physical_cmd and ack_status == "acknowledged" and reported_physical in {"ON", "OFF"}:
        cmd.status = "confirmed"
        cmd.confirmed_at = now
    else:
        cmd.status = ack_status

    default_note = (
        "Dry-run acknowledged by UNO R4 WiFi; D5 physical relay actuation kept DISABLED."
        if not is_physical_cmd
        else (
            f"Physical relay confirmed {reported_physical} by hardware sense."
            if cmd.status == "confirmed"
            else "GPIO command applied by UNO R4 WiFi; physical contact feedback remains UNKNOWN."
        )
    )
    raw_note = str(payload.get("note", "")).strip()
    cmd.ack_note = (raw_note or default_note)[:255]
    db.session.commit()

    return (
        {
            "status": cmd.status,
            "already_acknowledged": False,
            "physical_relay_control_enabled": physical_enabled,
            "command": cmd.to_dict(),
        },
        200,
    )


def list_hardware_relay_commands(device_id: str, limit: int = 20) -> tuple[dict, int]:
    """Return recent hardware relay commands (after expiring stale pending rows)."""
    cleaned_id = device_id.strip()
    if not is_hardware_device_id(cleaned_id):
        return (
            {
                "error": "SIMULATOR_HARDWARE_ISOLATION",
                "device_id": cleaned_id,
                "message": "Simulator devices do not expose hardware relay commands.",
            },
            403,
        )

    expire_stale_hardware_commands(cleaned_id)
    db.session.commit()
    rows = (
        HardwareRelayCommand.query.filter_by(device_id=cleaned_id)
        .order_by(HardwareRelayCommand.issued_at.desc(), HardwareRelayCommand.id.desc())
        .limit(min(max(int(limit), 1), 50))
        .all()
    )
    serialized = [row.to_dict() for row in rows]
    return (
        {
            "device_id": cleaned_id,
            "physical_relay_control_enabled": bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]),
            "latest_command": serialized[0] if serialized else None,
            "commands": serialized,
            "count": len(serialized),
        },
        200,
    )
