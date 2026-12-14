import { motion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Gauge,
  IndianRupee,
  Power,
  Sparkles,
  Zap,
} from "lucide-react";
import { HealthGauge } from "../animations/HealthGauge";
import { MotorIllustration } from "../animations/MotorIllustration";
import {
  CurrentFlowIcon,
  ThermometerIcon,
  VibrationWaveIcon,
  VoltageIcon,
} from "../animations/SensorIcons";
import { SensorCard } from "../components/SensorCard";
import { AutomaticRelayDemoCard } from "../components/AutomaticRelayDemoCard";
import { EmptyStateCard, LoadingSkeletonGrid, StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import type { ScreenId } from "../types/retroguard";
import { formatRelativeAge, formatShortTime, formatTimestamp } from "../utils/formatters";

interface DashboardPageProps {
  store: RetroGuardStore;
  onNavigate: (screen: ScreenId) => void;
}

function getTrend(vals: Array<number | null | undefined>): "up" | "down" | "flat" {
  const clean = vals.filter((v): v is number => v !== null && v !== undefined);
  if (clean.length < 3) return "flat";
  const last = clean[clean.length - 1];
  const prev = clean[clean.length - 3];
  const diff = last - prev;
  if (Math.abs(diff) < 0.02) return "flat";
  return diff > 0 ? "up" : "down";
}

export function DashboardPage({ store, onNavigate }: DashboardPageProps) {
  if (store.isInitialLoading) {
    return <LoadingSkeletonGrid count={8} />;
  }

  const device = store.latest?.device ?? store.deviceStatus?.device;
  const reading = store.latest?.reading;
  const isOnline = store.deviceStatus?.is_online ?? false;
  const isStale = store.latest?.is_stale ?? true;
  const thresholds = store.settings?.thresholds;
  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const reducedMotion = store.settings?.reduced_motion ?? false;

  const readings = store.history?.readings ?? [];
  const spark = (picker: (r: (typeof readings)[number]) => number | null) =>
    readings
      .slice(-14)
      .map((r, idx) => ({ idx, val: picker(r) }))
      .filter((p): p is { idx: number; val: number } => p.val !== null);

  const activeAlerts = store.alerts.filter((a) => a.status === "active");
  const health = store.healthAnalysis;

  const vOver = thresholds?.overvoltage_v ?? 5.6;
  const vUnder = thresholds?.undervoltage_v ?? 4.3;
  const cOver = thresholds?.overcurrent_a ?? 0.85;
  const tOver = thresholds?.overtemperature_c ?? 45.0;
  const vibWarn = thresholds?.vibration_warning_g ?? 0.25;
  const vibCrit = thresholds?.vibration_critical_g ?? 0.5;

  const voltageStatus =
    isStale || reading?.voltage == null
      ? { label: isStale ? "Stale" : "Missing", level: "muted" as const }
      : reading.voltage > vOver
        ? { label: "Overvoltage", level: "critical" as const }
        : (reading.relay_status === "ON" || reading.operating_status === "RUNNING") && reading.voltage < vUnder
          ? { label: "Undervoltage", level: "warning" as const }
          : { label: "Normal", level: "normal" as const };

  const currentStatus =
    isStale || reading?.current == null
      ? { label: isStale ? "Stale" : "Missing", level: "muted" as const }
      : reading.current > cOver
        ? { label: "Overcurrent", level: "critical" as const }
        : { label: "Normal", level: "normal" as const };

  const tempStatus =
    isStale || reading?.temperature == null
      ? { label: isStale ? "Stale" : "Missing", level: "muted" as const }
      : reading.temperature > tOver
        ? { label: "Hot", level: reading.temperature >= tOver + 10 ? ("critical" as const) : ("warning" as const) }
        : { label: "Normal", level: "normal" as const };

  const vibStatus =
    isStale || reading?.vibration == null
      ? { label: isStale ? "Stale" : "Missing", level: "muted" as const }
      : reading.vibration >= vibCrit
        ? { label: "Critical", level: "critical" as const }
        : reading.vibration >= vibWarn
          ? { label: "Elevated", level: "warning" as const }
          : { label: "Smooth", level: "normal" as const };

  return (
    <div className="space-y-6">
      {/* Hero Summary Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Appliance + Motor Overview */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rg-card rg-surface-mint flex flex-col justify-between p-5 lg:col-span-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  {device?.is_demo ? "SIMULATED UNIT" : "LIVE UNIT"}
                </span>
                <span className="text-xs font-medium text-slate-500">ID: {store.deviceId}</span>
              </div>
              <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-slate-900">
                {device?.name || "DC Motor Demo Unit"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Last telemetry: {formatTimestamp(device?.last_seen_at, tz)} (
                {formatRelativeAge(store.deviceStatus?.seconds_since_last_seen)})
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate("simulator")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-700 shadow-2xs transition hover:bg-emerald-50"
            >
              <Cpu className="h-3.5 w-3.5" />
              Open Virtual Lab
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <div className="flex justify-center rounded-2xl border border-emerald-100/80 bg-white/80 py-4">
              <MotorIllustration
                operatingStatus={device?.last_operating_status || "OFFLINE"}
                relayStatus={device?.last_relay_status || "UNKNOWN"}
                vibrationG={isStale ? null : reading?.vibration}
                temperatureC={isStale ? null : reading?.temperature}
                size="md"
              />
            </div>

            <div className="space-y-3">
              <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Reported Relay State</p>
                <div className="mt-1 flex items-center justify-between">
                  <span className="flex items-center gap-2 font-display text-lg font-bold text-slate-900">
                    <Power className={`h-4 w-4 ${device?.last_relay_status === "ON" ? "text-emerald-600" : "text-slate-400"}`} />
                    {device?.last_relay_status || "UNKNOWN"}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate("control")}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Controls →
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Maintenance Recommendation</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">
                  {health?.recommendations?.[0] || "Start the Virtual Arduino Simulator to receive live health advisories."}
                </p>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Health Score Card */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: reducedMotion ? 0 : 0.08 }}
          className="rg-card rg-surface-lavender flex flex-col items-center justify-between p-5 lg:col-span-5"
        >
          <div className="flex w-full items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">Appliance Health Score</h3>
              <p className="text-xs text-slate-500">Explainable rule & trend evaluation</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("health")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline"
            >
              Details <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="my-3">
            <HealthGauge
              score={health?.health_score ?? null}
              status={health?.health_status ?? "insufficient_data"}
              reducedMotion={reducedMotion}
            />
          </div>

          <div className="w-full space-y-2">
            <div className="rounded-2xl border border-violet-100 bg-white/85 px-3.5 py-2.5 text-xs text-slate-700">
              <span className="font-semibold text-violet-700">Reason: </span>
              {health?.reasons?.[0] || "Waiting for enough valid samples."}
            </div>
            {store.aiInsights?.latest_inference && (
              <div className="flex items-center justify-between rounded-xl border border-blue-100 bg-white/85 px-3 py-2 text-[11px]">
                <span className="font-semibold text-slate-700">Experimental AI (Sim-Trained)</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-bold ${
                    !store.aiInsights.latest_inference.available
                      ? "bg-slate-100 text-slate-500"
                      : store.aiInsights.latest_inference.is_anomaly
                        ? "bg-red-100 text-red-700"
                        : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  {store.aiInsights.latest_inference.behavior_label}
                  {store.aiInsights.latest_inference.anomaly_score !== null
                    ? ` (${store.aiInsights.latest_inference.anomaly_score})`
                    : ""}
                </span>
              </div>
            )}
          </div>
        </motion.section>
      </div>

      {!store.latest?.has_data && (
        <EmptyStateCard
          title="No Telemetry Readings Recorded Yet"
          description="Launch the Virtual Arduino Simulator (or run python -m simulator.virtual_arduino) to stream live readings into RetroGuard."
          action={
            <button
              type="button"
              onClick={() => onNavigate("simulator")}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Sparkles className="h-4 w-4" /> Go to Virtual Arduino Lab
            </button>
          }
        />
      )}

      {store.latest?.has_data && (!isOnline || isStale) && (
        <StatusBanner
          tone="warning"
          title="Device Offline or Reading Stale"
          message={`Last reading was received at ${formatShortTime(reading?.timestamp, tz)}. Stale sensor values are hidden from live gauges until telemetry resumes.`}
        />
      )}

      {/* Live Sensor Cards Grid */}
      <section aria-label="Sensor Telemetry Cards">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SensorCard
            title="Voltage"
            subtitle="DC supply rail"
            value={reading?.voltage}
            unit="V"
            decimals={2}
            tone="sky"
            icon={<VoltageIcon active={isOnline && !isStale} alert={voltageStatus.level === "critical"} />}
            statusLabel={voltageStatus.label}
            statusLevel={voltageStatus.level}
            trend={getTrend(readings.slice(-6).map((r) => r.voltage))}
            sparklineData={spark((r) => r.voltage)}
            sparklineColor="#3B82F6"
            isStale={!isOnline || isStale}
            reducedMotion={reducedMotion}
            delayIndex={0}
          />

          <SensorCard
            title="Current"
            subtitle="Motor draw"
            value={reading?.current}
            unit="A"
            decimals={3}
            tone="lavender"
            icon={<CurrentFlowIcon flowing={isOnline && !isStale && (reading?.current ?? 0) > 0.02} alert={currentStatus.level === "critical"} />}
            statusLabel={currentStatus.label}
            statusLevel={currentStatus.level}
            trend={getTrend(readings.slice(-6).map((r) => r.current))}
            sparklineData={spark((r) => r.current)}
            sparklineColor="#8B5CF6"
            isStale={!isOnline || isStale}
            reducedMotion={reducedMotion}
            delayIndex={1}
          />

          <SensorCard
            title="Temperature"
            subtitle="Housing thermal"
            value={reading?.temperature}
            unit="°C"
            decimals={1}
            tone="mint"
            icon={<ThermometerIcon temperatureC={reading?.temperature} thresholdC={tOver} />}
            statusLabel={tempStatus.label}
            statusLevel={tempStatus.level}
            trend={getTrend(readings.slice(-6).map((r) => r.temperature))}
            sparklineData={spark((r) => r.temperature)}
            sparklineColor="#10B981"
            isStale={!isOnline || isStale}
            reducedMotion={reducedMotion}
            delayIndex={2}
          />

          <SensorCard
            title="Vibration"
            subtitle="Dynamic RMS (excl. 1g)"
            value={reading?.vibration}
            unit="g"
            decimals={3}
            tone="champagne"
            icon={<VibrationWaveIcon vibrationG={reading?.vibration} warningG={vibWarn} />}
            statusLabel={vibStatus.label}
            statusLevel={vibStatus.level}
            trend={getTrend(readings.slice(-6).map((r) => r.vibration))}
            sparklineData={spark((r) => r.vibration)}
            sparklineColor="#F59E0B"
            isStale={!isOnline || isStale}
            reducedMotion={reducedMotion}
            delayIndex={3}
          />
        </div>
      </section>

      {/* Power, Energy, Cost & Recent Alerts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-12">
          <SensorCard
            title="Instantaneous Power"
            subtitle="P = V × I"
            value={reading?.power_w}
            unit="W"
            decimals={2}
            tone="sky"
            icon={<Zap className="h-5 w-5 text-blue-600" />}
            statusLabel={isOnline && !isStale ? "Live" : "Stale"}
            statusLevel={isOnline && !isStale ? "normal" : "muted"}
            sparklineData={spark((r) => r.power_w)}
            sparklineColor="#3B82F6"
            isStale={!isOnline || isStale}
            reducedMotion={reducedMotion}
            delayIndex={4}
          />

          <SensorCard
            title="Total Energy"
            subtitle={`${(store.energy?.total.energy_kwh ?? 0).toFixed(5)} kWh`}
            value={store.energy?.total.energy_wh ?? 0}
            unit="Wh"
            decimals={3}
            tone="mint"
            icon={<Gauge className="h-5 w-5 text-emerald-600" />}
            statusLabel="Integrated"
            statusLevel="normal"
            isStale={false}
            reducedMotion={reducedMotion}
            delayIndex={5}
          />

          <SensorCard
            title="Estimated Cost"
            subtitle={`Tariff ₹${(store.energy?.tariff_inr_per_kwh ?? 7.5).toFixed(2)}/kWh`}
            value={store.energy?.total.cost_inr ?? 0}
            unit="₹"
            decimals={4}
            tone="champagne"
            icon={<IndianRupee className="h-5 w-5 text-amber-600" />}
            statusLabel="Estimated"
            statusLevel="normal"
            isStale={false}
            reducedMotion={reducedMotion}
            delayIndex={6}
          />
        </div>

        {/* Separate 30s Automatic Relay Demo Card (non-physical, isolated from motor operation) */}
        <div className="lg:col-span-12">
          <AutomaticRelayDemoCard
            reading={reading}
            isOnline={isOnline}
            isStale={isStale}
            isCachedFallback={store.isCachedFallback}
            timezone={tz}
            reducedMotion={reducedMotion}
          />
        </div>

        {/* Recent Active Alerts */}
        <section className="rg-card flex flex-col justify-between p-4 lg:col-span-12">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">Recent Alerts</h3>
            <button
              type="button"
              onClick={() => onNavigate("alerts")}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              View all ({store.alerts.length}) →
            </button>
          </div>

          {activeAlerts.length === 0 ? (
            <p className="my-6 text-center text-xs text-slate-500">
              No active faults or warnings right now.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {activeAlerts.slice(0, 3).map((alert) => (
                <li
                  key={alert.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        alert.severity === "critical" ? "text-red-500" : "text-amber-500"
                      }`}
                    />
                    <div>
                      <p className="font-semibold text-slate-900">{alert.title}</p>
                      <p className="text-[11px] text-slate-500">{alert.description}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                    ×{alert.occurrence_count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
