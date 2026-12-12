import { TelemetryChart } from "../charts/TelemetryChart";
import { EmptyStateCard, StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import type { TimeRange } from "../types/retroguard";
import { formatShortTime } from "../utils/formatters";

const RANGES: Array<{ id: TimeRange; label: string }> = [
  { id: "recent", label: "Recent (30m)" },
  { id: "hourly", label: "Hourly (1h)" },
  { id: "daily", label: "Daily (24h)" },
];

export function LiveMonitoringPage({ store }: { store: RetroGuardStore }) {
  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const readings = store.history?.readings ?? [];
  const stats = store.history?.stats;
  const thresholds = store.settings?.thresholds;
  const latest = store.latest;
  const isOnline = store.deviceStatus?.is_online ?? false;

  const series = (getter: (r: (typeof readings)[number]) => number | null) =>
    readings.map((r) => ({
      time: formatShortTime(r.timestamp, tz),
      value: r.data_quality === "invalid" ? null : getter(r),
    }));

  const degradedCount = readings.filter((r) => r.data_quality !== "valid").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-900">Live Sensor Monitoring</h2>
          <p className="text-xs text-slate-500">
            Real-time graphs, min/max/average statistics, and sensor quality handling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => store.setHistoryRange(r.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  store.historyRange === r.id
                    ? "bg-emerald-600 text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {(!isOnline || latest?.is_stale) && (
        <StatusBanner
          tone="warning"
          title="Stale / Disconnected Stream"
          message="The device is currently offline or readings have exceeded the freshness timeout. Historical points are plotted below, but live status is marked offline."
        />
      )}

      {degradedCount > 0 && (
        <StatusBanner
          tone="warning"
          title={`${degradedCount} Missing or Invalid Frame(s) Detected`}
          message="Corrupted out-of-range frames and null channels are excluded from valid averages and plotted as gaps rather than fabricated values."
        />
      )}

      {readings.length === 0 ? (
        <EmptyStateCard
          title="No Readings in Selected Time Range"
          description="Try switching to Daily (24h) or start the Virtual Arduino Simulator to stream live samples."
        />
      ) : (
        <>
          {/* Min / Max / Avg Strip */}
          {stats && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: "Voltage", unit: "V", s: stats.voltage, dec: 2 },
                { label: "Current", unit: "A", s: stats.current, dec: 3 },
                { label: "Temperature", unit: "°C", s: stats.temperature, dec: 1 },
                { label: "Vibration", unit: "g", s: stats.vibration, dec: 3 },
                { label: "Power", unit: "W", s: stats.power_w, dec: 2 },
              ].map((item) => (
                <div key={item.label} className="rg-card p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-700">{item.label}</p>
                    <span className="text-[10px] font-medium text-slate-400">{item.s.count} valid</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1 text-center font-mono-num text-[11px]">
                    <div className="rounded-lg bg-slate-50 py-1">
                      <p className="text-[9px] text-slate-400 uppercase">Min</p>
                      <p className="font-semibold text-slate-800">{item.s.min !== null ? item.s.min.toFixed(item.dec) : "--"}</p>
                    </div>
                    <div className="rounded-lg bg-emerald-50/70 py-1">
                      <p className="text-[9px] text-emerald-600 uppercase">Avg</p>
                      <p className="font-semibold text-emerald-800">{item.s.avg !== null ? item.s.avg.toFixed(item.dec) : "--"}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 py-1">
                      <p className="text-[9px] text-slate-400 uppercase">Max</p>
                      <p className="font-semibold text-slate-800">{item.s.max !== null ? item.s.max.toFixed(item.dec) : "--"}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Individual Real-Time Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <TelemetryChart
              title="Voltage"
              unit="V"
              color="#3B82F6"
              data={series((r) => r.voltage)}
              threshold={thresholds?.overvoltage_v}
              thresholdLabel="Overvoltage"
            />
            <TelemetryChart
              title="Current"
              unit="A"
              color="#8B5CF6"
              data={series((r) => r.current)}
              threshold={thresholds?.overcurrent_a}
              thresholdLabel="Overcurrent"
            />
            <TelemetryChart
              title="Temperature"
              unit="°C"
              color="#10B981"
              data={series((r) => r.temperature)}
              threshold={thresholds?.overtemperature_c}
              thresholdLabel="Overheat"
            />
            <TelemetryChart
              title="Dynamic Vibration (RMS)"
              unit="g"
              color="#F59E0B"
              data={series((r) => r.vibration)}
              threshold={thresholds?.vibration_warning_g}
              thresholdLabel="Warn"
            />
          </div>

          <TelemetryChart
            title="Instantaneous Power Consumption (V × I)"
            unit="W"
            color="#0EA5E9"
            data={series((r) => r.power_w)}
            height={230}
          />
        </>
      )}
    </div>
  );
}
