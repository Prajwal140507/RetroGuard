"""Professional PDF report generator using ReportLab."""

from datetime import datetime, timezone
import io
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from reportlab.graphics.charts.lineplots import LinePlot
from reportlab.graphics.shapes import Drawing, String
from reportlab.graphics.widgets.markers import makeMarker
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.models import ensure_utc


class _NumberedCanvas(canvas.Canvas):
    """Canvas subclass that prints 'Page X of Y' in the footer."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_footer(total_pages)
            super().showPage()
        super().save()

    def _draw_footer(self, total_pages: int) -> None:
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#64748B"))
        self.drawString(18 * mm, 12 * mm, "RetroGuard — Monitor. Protect. Save. | NIE Mysuru")
        self.drawRightString(A4[0] - 18 * mm, 12 * mm, f"Page {self._pageNumber} of {total_pages}")
        self.restoreState()


def _fmt_dt(iso_or_dt, tz_name: str) -> str:
    if not iso_or_dt:
        return "N/A"
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("Asia/Kolkata")
    dt = datetime.fromisoformat(iso_or_dt) if isinstance(iso_or_dt, str) else ensure_utc(iso_or_dt)
    return dt.astimezone(tz).strftime("%d %b %Y %H:%M:%S")


def _build_power_chart_drawing(readings: list) -> Drawing | None:
    valid = [r for r in readings if r.power_w is not None and r.data_quality != "invalid"]
    if len(valid) < 2:
        return None
    sample_pts = valid[-40:]
    power_series = [(idx, float(r.power_w)) for idx, r in enumerate(sample_pts)]
    temp_series = [(idx, float(r.temperature)) for idx, r in enumerate(sample_pts) if r.temperature is not None]

    drawing = Drawing(480, 155)
    drawing.add(String(10, 140, "Recent Power (W, Blue) & Temperature (°C, Emerald)", fontSize=9, fillColor=colors.HexColor("#0F172A")))

    lp = LinePlot()
    lp.x = 35
    lp.y = 22
    lp.width = 430
    lp.height = 108
    data = [power_series]
    if len(temp_series) >= 2:
        data.append(temp_series)
    lp.data = data
    lp.lines[0].strokeColor = colors.HexColor("#3B82F6")
    lp.lines[0].strokeWidth = 2
    lp.lines[0].symbol = makeMarker("FilledCircle", size=2.5)
    if len(data) > 1:
        lp.lines[1].strokeColor = colors.HexColor("#10B981")
        lp.lines[1].strokeWidth = 1.6
    lp.xValueAxis.valueMin = 0
    lp.xValueAxis.valueMax = max(1, len(sample_pts) - 1)
    lp.xValueAxis.labels.fontSize = 7
    lp.yValueAxis.labels.fontSize = 7
    lp.yValueAxis.valueMin = 0
    drawing.add(lp)
    return drawing


def generate_pdf_report(
    *,
    device,
    settings,
    stats: dict,
    readings: list,
    energy_summary: dict,
    health_summary: dict,
    ai_metadata: dict,
    ai_history: list,
    alerts: list,
    period_label: str,
    source_filter: str,
) -> bytes:
    """Render a branded RetroGuard PDF report and return raw PDF bytes."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=20 * mm,
        title=f"RetroGuard Report — {device.id}",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "RGTitle",
        parent=styles["Heading1"],
        fontSize=18,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "RGSub",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#10B981"),
        spaceAfter=10,
    )
    h2_style = ParagraphStyle(
        "RGH2",
        parent=styles["Heading2"],
        fontSize=12,
        textColor=colors.HexColor("#0F172A"),
        spaceBefore=10,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "RGBody",
        parent=styles["Normal"],
        fontSize=8.8,
        leading=12.5,
        textColor=colors.HexColor("#334155"),
    )

    tz_name = settings.timezone or "Asia/Kolkata"
    generated_at = _fmt_dt(datetime.now(timezone.utc), tz_name)
    data_label = (
        "SIMULATED DEMONSTRATION DATA"
        if source_filter == "simulator" or device.is_demo
        else "REAL HARDWARE DATA"
    )

    elements = []
    header_tbl = Table(
        [
            [
                Paragraph("<b>RETROGUARD</b> — Appliance Health &amp; Energy Report", title_style),
                Paragraph(f"<b>{data_label}</b>", ParagraphStyle("RGTAG", parent=styles["Normal"], fontSize=8, alignment=2, textColor=colors.HexColor("#7C3AED"))),
            ],
            [
                Paragraph("Monitor. Protect. Save. | The National Institute of Engineering (NIE), Mysuru", subtitle_style),
                "",
            ],
        ],
        colWidths=[125 * mm, 49 * mm],
    )
    header_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#ECFDF5")),
                ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#10B981")),
                ("SPAN", (0, 1), (1, 1)),
                ("PADDING", (0, 0), (-1, -1), 6),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    elements.append(header_tbl)
    elements.append(Spacer(1, 8))

    meta_rows = [
        ["Device / Appliance", f"{device.name} ({device.id})", "Data Classification", data_label],
        ["Generated At", generated_at, "Reporting Period", period_label],
        ["Source Filter", source_filter.upper(), "Display Timezone", tz_name],
    ]
    meta_tbl = Table(meta_rows, colWidths=[34 * mm, 55 * mm, 34 * mm, 51 * mm])
    meta_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#475569")),
                ("TEXTCOLOR", (2, 0), (2, -1), colors.HexColor("#475569")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(meta_tbl)
    elements.append(Spacer(1, 6))

    # Sensor summary
    elements.append(Paragraph("1. Sensor Reading Summary", h2_style))
    sensor_rows = [["Channel", "Minimum", "Average", "Maximum", "Valid Samples"]]
    for key, label, unit, dec in [
        ("voltage", "Voltage", "V", 2),
        ("current", "Current", "A", 3),
        ("temperature", "Temperature", "°C", 1),
        ("vibration", "Dynamic Vibration", "g", 3),
        ("power_w", "Instantaneous Power", "W", 2),
    ]:
        s = stats.get(key, {})
        fmt = lambda v: f"{v:.{dec}f} {unit}" if v is not None else "--"
        sensor_rows.append([label, fmt(s.get("min")), fmt(s.get("avg")), fmt(s.get("max")), str(s.get("count", 0))])

    sensor_tbl = Table(sensor_rows, colWidths=[45 * mm, 32 * mm, 32 * mm, 32 * mm, 33 * mm])
    sensor_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#10B981")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("PADDING", (0, 0), (-1, -1), 4.5),
            ]
        )
    )
    elements.append(sensor_tbl)

    chart = _build_power_chart_drawing(readings)
    if chart is not None:
        elements.append(Spacer(1, 6))
        elements.append(chart)

    # Energy & Cost
    elements.append(Paragraph("2. Energy Consumption & Estimated Cost (₹)", h2_style))
    p_stats = energy_summary.get("power_stats", {})
    proj = energy_summary.get("projection", {})
    energy_rows = [
        ["Period", "Energy (Wh)", "Energy (kWh)", "Estimated Cost (₹)", "Monitored Duration"],
        ["Today", f"{energy_summary['today']['energy_wh']:.4f}", f"{energy_summary['today']['energy_kwh']:.6f}", f"₹{energy_summary['today']['cost_inr']:.4f}", f"{energy_summary['today']['monitored_seconds']:.1f} s"],
        ["Yesterday", f"{energy_summary['yesterday']['energy_wh']:.4f}", f"{energy_summary['yesterday']['energy_kwh']:.6f}", f"₹{energy_summary['yesterday']['cost_inr']:.4f}", f"{energy_summary['yesterday']['monitored_seconds']:.1f} s"],
        ["Last 7 Days", f"{energy_summary['weekly']['energy_wh']:.4f}", f"{energy_summary['weekly']['energy_kwh']:.6f}", f"₹{energy_summary['weekly']['cost_inr']:.4f}", f"{energy_summary['weekly']['monitored_seconds']:.1f} s"],
        ["Last 30 Days", f"{energy_summary['monthly']['energy_wh']:.4f}", f"{energy_summary['monthly']['energy_kwh']:.6f}", f"₹{energy_summary['monthly']['cost_inr']:.4f}", f"{energy_summary['monthly']['monitored_seconds']:.1f} s"],
        ["All Time Total", f"{energy_summary['total']['energy_wh']:.4f}", f"{energy_summary['total']['energy_kwh']:.6f}", f"₹{energy_summary['total']['cost_inr']:.4f}", f"{energy_summary['total']['monitored_seconds']:.1f} s"],
    ]
    energy_tbl = Table(energy_rows, colWidths=[34 * mm, 34 * mm, 36 * mm, 36 * mm, 34 * mm])
    energy_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#3B82F6")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("PADDING", (0, 0), (-1, -1), 4.5),
            ]
        )
    )
    elements.append(energy_tbl)
    elements.append(Spacer(1, 4))
    elements.append(
        Paragraph(
            f"Tariff: ₹{energy_summary['tariff_inr_per_kwh']:.2f}/kWh | Operating Duration: {p_stats.get('operating_duration_seconds', 0):.1f} s | "
            f"Skipped Gap Intervals: {energy_summary.get('skipped_gap_intervals', 0)} | "
            f"Projected Monthly (ESTIMATED): {('₹' + str(proj['estimated_monthly_cost_inr'])) if proj.get('available') else 'Insufficient data'}",
            body_style,
        )
    )

    # Appliance Health & Advisories
    elements.append(Paragraph("3. Appliance Health & Maintenance Advisories", h2_style))
    score_val = health_summary.get("health_score")
    elements.append(
        Paragraph(
            f"<b>Status:</b> {health_summary.get('health_label', health_summary.get('health_status'))} "
            f"| <b>Score:</b> {f'{score_val}/100' if score_val is not None else 'N/A'} "
            f"<i>({health_summary.get('score_disclaimer', '')})</i>",
            body_style,
        )
    )
    factors = health_summary.get("score_factors", [])
    if factors:
        factor_rows = [["Health Factor", "Deduction", "Status", "Detail"]]
        for f in factors:
            factor_rows.append([f.get("factor", ""), f"-{f.get('deduction', 0)}", f.get("status", "").upper(), f.get("detail", "")])
        factor_tbl = Table(factor_rows, colWidths=[48 * mm, 22 * mm, 24 * mm, 80 * mm])
        factor_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#06B6D4")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.6),
                    ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(Spacer(1, 4))
        elements.append(KeepTogether(factor_tbl))
    for reason in health_summary.get("reasons", [])[:4]:
        elements.append(Paragraph(f"• {reason}", body_style))
    for adv in health_summary.get("advisories", [])[:3]:
        elements.append(
            Paragraph(
                f"• <b>[{adv.get('severity', 'info').upper()}] {adv.get('title')}:</b> {adv.get('recommendation')} "
                f"<i>({adv.get('observation_period', '')})</i>",
                body_style,
            )
        )

    # AI Anomaly Analysis
    elements.append(Paragraph("4. Experimental AI Anomaly Analysis (Isolation Forest)", h2_style))
    latest_ai = ai_history[-1] if ai_history else None
    anomaly_hits = sum(1 for item in ai_history if item.get("is_anomaly"))
    elements.append(
        Paragraph(
            f"<b>Model:</b> {ai_metadata.get('model_version', 'unavailable')} "
            f"({'Available' if ai_metadata.get('available') else 'Unavailable'}) | "
            f"<b>Recent Samples Analyzed:</b> {len(ai_history)} ({anomaly_hits} unusual) | "
            f"<b>Latest Behaviour:</b> {latest_ai.get('behavior_label') if latest_ai else 'N/A'}",
            body_style,
        )
    )
    elements.append(
        Paragraph(
            f"<i>{ai_metadata.get('training_summary', {}).get('disclaimer', '')}</i>",
            body_style,
        )
    )

    # Alert History
    elements.append(Paragraph("5. Alert History (Latest 10)", h2_style))
    if not alerts:
        elements.append(Paragraph("No alerts recorded for the selected scope.", body_style))
    else:
        alert_rows = [["Time", "Alert", "Severity", "Occurrences", "Status"]]
        for a in alerts[:10]:
            alert_rows.append(
                [
                    _fmt_dt(a.last_triggered_at, tz_name),
                    a.title,
                    a.severity.upper(),
                    f"x{a.occurrence_count}",
                    f"{a.status}{' (Ack)' if a.acknowledged else ''}",
                ]
            )
        alert_tbl = Table(alert_rows, colWidths=[40 * mm, 56 * mm, 24 * mm, 24 * mm, 30 * mm])
        alert_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#8B5CF6")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.8),
                    ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(alert_tbl)

    doc.build(elements, canvasmaker=_NumberedCanvas)
    return buffer.getvalue()
