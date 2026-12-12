import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import { AnimatedLogo } from "../animations/AnimatedLogo";
import { AnimatedNumber } from "../animations/AnimatedNumber";
import { HealthGauge } from "../animations/HealthGauge";
import { MotorIllustration } from "../animations/MotorIllustration";
import { ConnectivityBadges } from "../components/ConnectivityBadges";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { retroApi } from "../services/api";

const DEMO_SEQUENCE = [
  { scenario: "normal", title: "Normal Operation", detail: "Nominal 5.0 V DC motor load; healthy baseline." },
  { scenario: "overvoltage", title: "Abnormal Voltage", detail: "Supply voltage exceeds 5.6 V demonstration limit." },
  { scenario: "overcurrent", title: "Abnormal Current", detail: "Mechanical overload current exceeds 0.85 A." },
  { scenario: "overheating", title: "Overheating", detail: "Thermal rise above 45.0 °C demonstration threshold." },
  { scenario: "abnormal_vibration", title: "Abnormal Vibration", detail: "Dynamic RMS vibration above 0.50 g threshold." },
  { scenario: "normal", title: "Recovery to Normal", detail: "Restoring nominal telemetry & clearing active alerts." },
];

export function PresentationPage({
  store,
  onExit,
}: {
  store: RetroGuardStore;
  onExit: () => void;
}) {
  const [sequenceState, setSequenceState] = useState<"idle" | "playing" | "paused">("idle");
  const [stepIndex, setStepIndex] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const advanceStep = async (idx: number) => {
    if (idx >= DEMO_SEQUENCE.length) {
      setSequenceState("idle");
      setStepIndex(0);
      return;
    }
    setStepIndex(idx);
    const step = DEMO_SEQUENCE[idx];
    try {
      const ok = await store.runProtectedAction(async () => {
        await retroApi.startSimulator(store.deviceId, 1.5);
        await retroApi.setSimulatorScenario(store.deviceId, step.scenario);
      });
      if (!ok) {
        setSequenceState("paused");
        return;
      }
      setNotice(null);
      timerRef.current = window.setTimeout(() => advanceStep(idx + 1), 6000);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to advance guided demo.");
      setSequenceState("paused");
    }
  };

  const handleStart = () => {
    if (store.operatingMode === "hardware") {
      setNotice("Guided Presentation simulation is locked in Hardware Mode. Switch to Demo Mode to run simulated scenarios.");
      return;
    }
    clearTimer();
    setSequenceState("playing");
    advanceStep(sequenceState === "paused" ? stepIndex : 0);
  };

  const handlePause = () => {
    clearTimer();
    setSequenceState("paused");
  };

  const handleStop = async () => {
    clearTimer();
    setSequenceState("idle");
    setStepIndex(0);
    try {
      await store.runProtectedAction(async () => {
        await retroApi.stopSimulator(store.deviceId);
      });
    } catch {
      // Ignore stop error if locked
    }
  };

  const handleReset = async () => {
    if (store.operatingMode === "hardware") {
      setNotice("Guided Presentation simulation is locked in Hardware Mode. Switch to Demo Mode to run simulated scenarios.");
      return;
    }
    clearTimer();
    setSequenceState("idle");
    setStepIndex(0);
    try {
      await store.runProtectedAction(async () => {
        await retroApi.startSimulator(store.deviceId, 2.0);
        await retroApi.setSimulatorScenario(store.deviceId, "normal");
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Reset failed.");
    }
  };

  const device = store.latest?.device ?? store.deviceStatus?.device;
  const reading = store.latest?.reading;
  const isOnline = store.deviceStatus?.is_online ?? false;
  const isStale = store.latest?.is_stale ?? true;
  const reducedMotion = store.settings?.reduced_motion ?? false;
  const activeAlerts = store.alerts.filter((a) => a.status === "active");
  const latestAlert = activeAlerts[0] ?? store.alerts[0] ?? null;
  const latestAi = store.aiInsights?.latest_inference;

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Top Presentation Header */}
        <header className="rg-card rg-glass flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <AnimatedLogo size={42} pulse={isOnline} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
                  RETRO<span className="text-emerald-600">GUARD</span>
                </h1>
                <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-bold text-violet-800">
                  PRESENTATION MODE • DEMO DATA
                </span>
              </div>
              <p className="text-xs font-semibold text-blue-600">
                Monitor. Protect. Save. — Software-Only Simulator Demonstration
              </p>
            </div>
          </div>

          <ConnectivityBadges
            backendConnected={store.backendConnected}
            deviceOnline={isOnline}
            isSyncing={store.isSyncing}
            isDemo={true}
            isStale={isStale}
            isCachedFallback={store.isCachedFallback}
          />

          <button
            type="button"
            onClick={() => {
              clearTimer();
              onExit();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Minimize2 className="h-4 w-4" /> Exit Presentation
          </button>
        </header>

        {notice && <StatusBanner tone="warning" title="Demonstration Control" message={notice} />}

        {/* Guided Demonstration Bar */}
        <section className="rg-card rg-surface-lavender p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-violet-800 uppercase">
                Guided Demonstration Sequence ({sequenceState.toUpperCase()})
              </p>
              <p className="text-sm font-semibold text-slate-900">
                {DEMO_SEQUENCE[stepIndex].title}:{" "}
                <span className="font-normal text-slate-600">{DEMO_SEQUENCE[stepIndex].detail}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {sequenceState !== "playing" ? (
                <button
                  type="button"
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Play className="h-3.5 w-3.5" /> {sequenceState === "paused" ? "Resume" : "Start Demo"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePause}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-600"
                >
                  <Pause className="h-3.5 w-3.5" /> Pause
                </button>
              )}
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Normal
              </button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {DEMO_SEQUENCE.map((s, idx) => (
              <div
                key={`${s.scenario}-${idx}`}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${
                  idx === stepIndex && sequenceState !== "idle"
                    ? "border-violet-400 bg-white text-violet-900 ring-2 ring-violet-200"
                    : "border-violet-100 bg-white/70 text-slate-500"
                }`}
              >
                {idx + 1}. {s.title}
              </div>
            ))}
          </div>
        </section>

        {/* Main Fullscreen Telemetry Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Motor + Health + AI */}
          <div className="rg-card rg-surface-mint flex flex-col items-center justify-center p-6 lg:col-span-4">
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              {device?.name || "DC Motor Demo Unit"}
            </h2>
            <p className="mb-3 text-xs text-slate-500">Scenario: {store.simulatorState?.scenario || "normal"}</p>
            <MotorIllustration
              operatingStatus={device?.last_operating_status || "OFFLINE"}
              relayStatus={device?.last_relay_status || "UNKNOWN"}
              vibrationG={isStale ? null : reading?.vibration}
              temperatureC={isStale ? null : reading?.temperature}
              size="lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:col-span-5">
            {[
              { label: "Voltage", val: reading?.voltage, dec: 2, unit: "V", tone: "rg-surface-sky" },
              { label: "Current", val: reading?.current, dec: 3, unit: "A", tone: "rg-surface-lavender" },
              { label: "Temperature", val: reading?.temperature, dec: 1, unit: "°C", tone: "rg-surface-mint" },
              { label: "Vibration (RMS)", val: reading?.vibration, dec: 3, unit: "g", tone: "rg-surface-champagne" },
              { label: "Power", val: reading?.power_w, dec: 2, unit: "W", tone: "rg-surface-sky" },
              {
                label: "Energy / Cost",
                val: store.energy?.total.energy_wh ?? 0,
                dec: 3,
                unit: `Wh (₹${(store.energy?.total.cost_inr ?? 0).toFixed(4)})`,
                tone: "rg-surface-mint",
              },
            ].map((m, idx) => (
              <div key={m.label} className={`rg-card ${m.tone} flex flex-col justify-between p-4`}>
                <p className="text-[11px] font-bold text-slate-500 uppercase">{m.label}</p>
                <p className="mt-2 text-2xl font-extrabold text-slate-900">
                  <AnimatedNumber
                    value={idx < 5 && (!isOnline || isStale) ? null : m.val}
                    decimals={m.dec}
                    reducedMotion={reducedMotion}
                  />
                </p>
                <p className="text-xs font-semibold text-slate-500">{m.unit}</p>
              </div>
            ))}
          </div>

          <div className="rg-card rg-surface-lavender flex flex-col items-center justify-between p-5 lg:col-span-3">
            <h3 className="font-display text-sm font-bold text-slate-900">Health &amp; AI Status</h3>
            <HealthGauge
              score={store.healthAnalysis?.health_score ?? null}
              status={store.healthAnalysis?.health_status ?? "insufficient_data"}
              size={140}
              reducedMotion={reducedMotion}
            />
            <div className="mt-3 w-full rounded-xl border border-blue-100 bg-white/90 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <BrainCircuit className="h-4 w-4 text-blue-600" />
                <span>AI (Sim-Trained):</span>
              </div>
              <p className="mt-1 font-semibold text-blue-700">
                {latestAi?.behavior_label || "Unavailable"}
                {latestAi?.anomaly_score !== null && latestAi?.anomaly_score !== undefined
                  ? ` (${latestAi.anomaly_score}/100)`
                  : ""}
              </p>
            </div>
          </div>
        </div>

        {/* Latest Alert Banner */}
        <section className="rg-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <AlertTriangle
              className={`h-5 w-5 ${
                latestAlert?.status === "active"
                  ? latestAlert.severity === "critical"
                    ? "text-red-500"
                    : "text-amber-500"
                  : "text-emerald-600"
              }`}
            />
            <div className="text-xs">
              <p className="font-bold text-slate-900">
                Latest Alert:{" "}
                {latestAlert
                  ? `${latestAlert.title} (${latestAlert.status.toUpperCase()} ×${latestAlert.occurrence_count})`
                  : "No alerts recorded"}
              </p>
              <p className="text-slate-600">
                {latestAlert ? latestAlert.description : "All monitored parameters are currently within baseline."}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-slate-400">
            Virtual Arduino → Flask REST API → SQLite → Analytics &amp; AI
          </span>
        </section>
      </div>
    </div>
  );
}
