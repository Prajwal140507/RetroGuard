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


def enqueue_hardware_relay_dry_run(
    *,
    device_id: str,
    desired_state: str,
    requested_by: str,
    client_request_id: str | None = None,
    ttl_seconds: int = 20,
) -> tuple[dict, int]:
    """Queue a non-actuating dry-run command for a hardware device."""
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

    desired = str(desired_state or "").strip().upper()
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
    ttl = max(10, min(ttl, 60))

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
                    "physical_relay_control_enabled": bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]),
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
        if item.requested_state == desired and item.command_mode == "dry_run":
            db.session.commit()
            return (
                {
                    "status": item.status,
                    "deduplicated": True,
                    "physical_relay_control_enabled": bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]),
                    "command": item.to_dict(),
                },
                200,
            )
        item.status = "superseded"
        item.ack_note = f"Superseded by newer {desired} dry-run request."

    now = utc_now()
    cmd = HardwareRelayCommand(
        command_id=f"hwcmd-{uuid.uuid4().hex[:12]}",
        client_request_id=req_id,
        device_id=cleaned_id,
        requested_state=desired,
        command_mode="dry_run",
        status="requested",
        physical_actuation=False,
        physical_confirmed_state="UNKNOWN",
        requested_by=requested_by or "operator",
        ack_note="Queued dry-run command (D5 physical actuation disabled).",
        issued_at=now,
        expires_at=now + timedelta(seconds=ttl),
    )
    db.session.add(cmd)
    db.session.commit()

    return (
        {
            "status": "requested",
            "deduplicated": False,
            "physical_relay_control_enabled": bool(current_app.config["ALLOW_PHYSICAL_RELAY_CONTROL"]),
            "command": cmd.to_dict(),
        },
        202,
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
    if cmd.status == "requested":
        cmd.status = "delivered"
        cmd.delivered_at = now
        cmd.ack_note = "Delivered to UNO R4 WiFi over HTTPS (dry-run; D5 disabled)."
    db.session.commit()

    remaining_s = max(0, int((ensure_utc(cmd.expires_at) - now).total_seconds()))
    return {
        "command_id": cmd.command_id,
        "requested_state": cmd.requested_state,
        "command_mode": cmd.command_mode,
        "physical_actuation": False,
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
    cmd.acknowledged_at = now
    cmd.physical_actuation = False if not physical_enabled else bool(payload.get("physical_actuation", False))
    cmd.physical_confirmed_state = "UNKNOWN" if not physical_enabled else reported_physical
    cmd.status = ack_status

    default_note = (
        "Dry-run acknowledged by UNO R4 WiFi; D5 physical relay actuation kept DISABLED."
        if not physical_enabled
        else "Acknowledged by hardware."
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
