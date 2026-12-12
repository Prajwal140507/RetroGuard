"""Power, timestamp-based energy integration, and INR cost calculations."""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from sqlalchemy import func

from app.extensions import db
from app.models import EnergyRecord, SensorReading, ensure_utc


def compute_instantaneous_power_w(
    voltage: float | None,
    current: float | None,
    data_quality: str,
) -> float | None:
    """Compute Power (W) = Voltage (V) * Current (A) when both sensors are valid."""
    if data_quality == "invalid" or voltage is None or current is None:
        return None
    if voltage < 0 or current < 0:
        return None
    return round(voltage * current, 4)


def integrate_energy_for_reading(
    reading: SensorReading,
    tariff_inr_per_kwh: float,
    max_gap_seconds: int = 60,
) -> EnergyRecord:
    """Integrate energy (Wh, kWh) and INR cost from actual elapsed UTC sample intervals.

    Never integrates across unexplained gaps (> max_gap_seconds) or invalid power readings.
    """
    current_ts = ensure_utc(reading.recorded_at)

    if reading.power_w is None or reading.data_quality == "invalid":
        record = EnergyRecord(
            device_id=reading.device_id,
            reading_id=reading.id,
            source=reading.source,
            is_demo=reading.is_demo,
            period_start=current_ts,
            period_end=current_ts,
            elapsed_seconds=0.0,
            avg_power_w=0.0,
            energy_wh=0.0,
            energy_kwh=0.0,
            tariff_inr_per_kwh=tariff_inr_per_kwh,
            cost_inr=0.0,
            integration_status="skipped_invalid",
        )
        db.session.add(record)
        return record

    prev_reading = (
        SensorReading.query.filter(
            SensorReading.device_id == reading.device_id,
            SensorReading.source == reading.source,
            SensorReading.id != reading.id,
            SensorReading.power_w.isnot(None),
            SensorReading.data_quality != "invalid",
            SensorReading.recorded_at <= current_ts,
        )
        .order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc())
        .first()
    )

    if prev_reading is None:
        record = EnergyRecord(
            device_id=reading.device_id,
            reading_id=reading.id,
            source=reading.source,
            is_demo=reading.is_demo,
            period_start=current_ts,
            period_end=current_ts,
            elapsed_seconds=0.0,
            avg_power_w=reading.power_w,
            energy_wh=0.0,
            energy_kwh=0.0,
            tariff_inr_per_kwh=tariff_inr_per_kwh,
            cost_inr=0.0,
            integration_status="first_sample",
        )
        db.session.add(record)
        return record

    prev_ts = ensure_utc(prev_reading.recorded_at)
    elapsed_seconds = (current_ts - prev_ts).total_seconds()

    if elapsed_seconds <= 0:
        status = "skipped_invalid"
        avg_power_w = 0.0
        energy_wh = 0.0
    elif elapsed_seconds > max_gap_seconds:
        # Do not accumulate energy across unexplained data gaps or offline intervals
        status = "skipped_gap"
        avg_power_w = 0.0
        energy_wh = 0.0
    else:
        status = "integrated"
        avg_power_w = (prev_reading.power_w + reading.power_w) / 2.0
        energy_wh = avg_power_w * (elapsed_seconds / 3600.0)

    energy_kwh = energy_wh / 1000.0
    cost_inr = energy_kwh * tariff_inr_per_kwh

    record = EnergyRecord(
        device_id=reading.device_id,
        reading_id=reading.id,
        source=reading.source,
        is_demo=reading.is_demo,
        period_start=prev_ts,
        period_end=current_ts,
        elapsed_seconds=max(0.0, elapsed_seconds),
        avg_power_w=avg_power_w,
        energy_wh=energy_wh,
        energy_kwh=energy_kwh,
        tariff_inr_per_kwh=tariff_inr_per_kwh,
        cost_inr=cost_inr,
        integration_status=status,
    )
    db.session.add(record)
    return record


def _aggregate_period(
    device_id: str,
    source: str | None,
    start_utc: datetime | None,
    end_utc: datetime | None = None,
) -> dict:
    query = db.session.query(
        func.coalesce(func.sum(EnergyRecord.energy_wh), 0.0),
        func.coalesce(func.sum(EnergyRecord.energy_kwh), 0.0),
        func.coalesce(func.sum(EnergyRecord.cost_inr), 0.0),
        func.coalesce(func.sum(EnergyRecord.elapsed_seconds), 0.0),
    ).filter(
        EnergyRecord.device_id == device_id,
        EnergyRecord.integration_status == "integrated",
    )
    if source:
        query = query.filter(EnergyRecord.source == source)
    if start_utc is not None:
        query = query.filter(EnergyRecord.period_end >= start_utc)
    if end_utc is not None:
        query = query.filter(EnergyRecord.period_end <= end_utc)

    wh, kwh, cost, secs = query.one()
    return {
        "energy_wh": round(float(wh), 6),
        "energy_kwh": round(float(kwh), 8),
        "cost_inr": round(float(cost), 6),
        "monitored_seconds": round(float(secs), 1),
    }


def _compute_power_and_operating_stats(
    device_id: str,
    source: str | None,
    start_utc: datetime | None = None,
    end_utc: datetime | None = None,
) -> dict:
    reading_q = SensorReading.query.filter(
        SensorReading.device_id == device_id,
        SensorReading.power_w.isnot(None),
        SensorReading.data_quality != "invalid",
    )
    if source:
        reading_q = reading_q.filter(SensorReading.source == source)
    if start_utc is not None:
        reading_q = reading_q.filter(SensorReading.recorded_at >= start_utc)
    if end_utc is not None:
        reading_q = reading_q.filter(SensorReading.recorded_at <= end_utc)

    min_p, max_p, avg_p, cnt = reading_q.with_entities(
        func.min(SensorReading.power_w),
        func.max(SensorReading.power_w),
        func.avg(SensorReading.power_w),
        func.count(SensorReading.power_w),
    ).one()

    op_q = (
        db.session.query(func.coalesce(func.sum(EnergyRecord.elapsed_seconds), 0.0))
        .join(SensorReading, EnergyRecord.reading_id == SensorReading.id)
        .filter(
            EnergyRecord.device_id == device_id,
            EnergyRecord.integration_status == "integrated",
            SensorReading.operating_status == "RUNNING",
        )
    )
    if source:
        op_q = op_q.filter(EnergyRecord.source == source)
    if start_utc is not None:
        op_q = op_q.filter(EnergyRecord.period_end >= start_utc)
    if end_utc is not None:
        op_q = op_q.filter(EnergyRecord.period_end <= end_utc)

    op_seconds = float(op_q.scalar() or 0.0)
    return {
        "min_power_w": round(float(min_p), 4) if min_p is not None else None,
        "max_power_w": round(float(max_p), 4) if max_p is not None else None,
        "avg_power_w": round(float(avg_p), 4) if avg_p is not None else None,
        "valid_power_samples": int(cnt or 0),
        "operating_duration_seconds": round(op_seconds, 1),
    }


def build_energy_summary(
    device_id: str,
    tariff_inr_per_kwh: float,
    timezone_name: str = "Asia/Kolkata",
    source: str | None = None,
    custom_start: datetime | None = None,
    custom_end: datetime | None = None,
) -> dict:
    """Compute energy totals, yesterday/today/weekly/monthly/custom INR costs, and projections."""
    now_utc = datetime.now(timezone.utc)
    try:
        user_tz = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError:
        user_tz = ZoneInfo("Asia/Kolkata")

    local_now = now_utc.astimezone(user_tz)
    today_start_utc = local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    yesterday_start_utc = today_start_utc - timedelta(days=1)
    week_start_utc = now_utc - timedelta(days=7)
    month_start_utc = now_utc - timedelta(days=30)

    total_stats = _aggregate_period(device_id, source, None)
    today_stats = _aggregate_period(device_id, source, today_start_utc)
    yesterday_stats = _aggregate_period(device_id, source, yesterday_start_utc, today_start_utc)
    weekly_stats = _aggregate_period(device_id, source, week_start_utc)
    monthly_stats = _aggregate_period(device_id, source, month_start_utc)
    custom_stats = (
        _aggregate_period(device_id, source, custom_start, custom_end)
        if custom_start is not None or custom_end is not None
        else None
    )

    power_stats = _compute_power_and_operating_stats(device_id, source, custom_start, custom_end)

    latest_query = SensorReading.query.filter(
        SensorReading.device_id == device_id,
        SensorReading.power_w.isnot(None),
    )
    if source:
        latest_query = latest_query.filter(SensorReading.source == source)
    latest_reading = latest_query.order_by(SensorReading.recorded_at.desc()).first()
    instantaneous_power_w = round(latest_reading.power_w, 3) if latest_reading and latest_reading.power_w is not None else None

    recent_records_q = EnergyRecord.query.filter(
        EnergyRecord.device_id == device_id,
        EnergyRecord.period_end >= now_utc - timedelta(hours=24),
        EnergyRecord.integration_status == "integrated",
    )
    if source:
        recent_records_q = recent_records_q.filter(EnergyRecord.source == source)
    recent_records = recent_records_q.order_by(EnergyRecord.period_end.asc()).all()

    hourly_map: dict[str, dict] = {}
    for rec in recent_records:
        local_end = ensure_utc(rec.period_end).astimezone(user_tz)
        bucket = local_end.strftime("%Y-%m-%d %H:00")
        if bucket not in hourly_map:
            hourly_map[bucket] = {
                "bucket": bucket,
                "label": local_end.strftime("%H:%M"),
                "energy_wh": 0.0,
                "energy_kwh": 0.0,
                "cost_inr": 0.0,
                "avg_power_w": 0.0,
                "_weight": 0.0,
            }
        entry = hourly_map[bucket]
        entry["energy_wh"] += rec.energy_wh
        entry["energy_kwh"] += rec.energy_kwh
        entry["cost_inr"] += rec.cost_inr
        entry["avg_power_w"] += rec.avg_power_w * rec.elapsed_seconds
        entry["_weight"] += rec.elapsed_seconds

    hourly_series = []
    for entry in hourly_map.values():
        avg_p = entry["avg_power_w"] / entry["_weight"] if entry["_weight"] > 0 else 0.0
        hourly_series.append({
            "bucket": entry["bucket"],
            "label": entry["label"],
            "energy_wh": round(entry["energy_wh"], 6),
            "energy_kwh": round(entry["energy_kwh"], 8),
            "cost_inr": round(entry["cost_inr"], 6),
            "avg_power_w": round(avg_p, 2),
        })

    monitored_secs = total_stats["monitored_seconds"]
    if monitored_secs >= 10.0 and total_stats["energy_kwh"] > 0:
        avg_rate_kwh_per_hour = total_stats["energy_kwh"] / (monitored_secs / 3600.0)
        est_daily_kwh = round(avg_rate_kwh_per_hour * 24.0, 5)
        est_monthly_kwh = round(est_daily_kwh * 30.0, 4)
        projected = {
            "estimated": True,
            "available": True,
            "basis": f"Extrapolated from {round(monitored_secs, 1)} s of valid monitored intervals assuming continuous operation at observed average load.",
            "estimated_daily_kwh": est_daily_kwh,
            "estimated_daily_cost_inr": round(est_daily_kwh * tariff_inr_per_kwh, 4),
            "estimated_monthly_kwh": est_monthly_kwh,
            "estimated_monthly_cost_inr": round(est_monthly_kwh * tariff_inr_per_kwh, 2),
        }
    else:
        projected = {
            "estimated": True,
            "available": False,
            "basis": "Insufficient valid integrated energy intervals to project future cost.",
            "estimated_daily_kwh": None,
            "estimated_daily_cost_inr": None,
            "estimated_monthly_kwh": None,
            "estimated_monthly_cost_inr": None,
        }

    skipped_gaps_q = EnergyRecord.query.filter(
        EnergyRecord.device_id == device_id,
        EnergyRecord.integration_status == "skipped_gap",
    )
    if source:
        skipped_gaps_q = skipped_gaps_q.filter(EnergyRecord.source == source)

    return {
        "device_id": device_id,
        "source_filter": source or "all",
        "tariff_inr_per_kwh": tariff_inr_per_kwh,
        "instantaneous_power_w": instantaneous_power_w,
        "power_stats": power_stats,
        "total": total_stats,
        "today": today_stats,
        "yesterday": yesterday_stats,
        "weekly": weekly_stats,
        "monthly": monthly_stats,
        "custom_range": custom_stats,
        "hourly_series": hourly_series,
        "projection": projected,
        "skipped_gap_intervals": skipped_gaps_q.count(),
    }
