import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  Activity,
  ArrowRight,
  Cpu,
  Database,
  Play,
  Power,
  RotateCcw,
  Server,
  Sliders,
  Sparkles,
  Square,
} from "lucide-react";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { retroApi } from "../services/api";
import { formatShortTime, formatTimestamp } from "../utils/formatters";

const SCENARIO_META: Array<{ id: string; label: string }> = [
  { id: "normal", label: "Normal Operation" },
  { id: "overvoltage", label: "Overvoltage" },
  { id: "undervoltage", label: "Undervoltage" },
  { id: "overcurrent", label: "Overcurrent" },
  { id: "overheating", label: "Overheating" },
  { id: "abnormal_vibration", label: "Abnormal Vibration" },
  { id: "multiple_abnormalities", label: "Multiple Faults" },
  { id: "device_disconnection", label: "Disconnection" },
  { id: "device_reconnection", label: "Reconnection" },
  { id: "missing_sensor_data", label: "Missing Sensor Data" },
  { id: "invalid_sensor_readings", label: "Invalid Readings" },
  { id: "gradual_deterioration", label: "Gradual Deterioration" },
  { id: "appliance_off", label: "Appliance OFF" },
];

const GUIDED_DEMO_STEPS = [
  {
    scenario: "normal",
    label: "1. Normal Baseline",
    note: "Streaming nominal 5.0 V DC motor readings; health score stays Healthy.",
  },
  {
    scenario: "overcurrent",
    label: "2. Overcurrent Fault",
    note: "Simulating mechanical overload (> 0.85 A) — triggers alert, AI anomaly & lowers health score.",
  },
  {
    scenario: "overheating",
    label: "3. Thermal Rise",
    note: "Simulating gradual thermal rise (> 45 °C) — generates ventilation maintenance advisory.",
  },
  {
    scenario: "normal",
    label: "4. Recovery & Reset",
    note: "Restoring nominal readings — active threshold & AI alerts automatically recover.",
  },
];

export function SimulatorLabPage({ store }: { store: RetroGuardStore }) {
  const sim = store.simulatorState;
  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const reading = store.latest?.reading;

  const [voltage, setVoltage] = useState(5.0);
  const [current, setCurrent] = useState(0.28);
  const [temperature, setTemperature] = useState(30.0);
  const [vibration, setVibration] = useState(0.08);
  const [intervalSec, setIntervalSec] = useState(sim?.interval_seconds ?? 2.0);
  const [statusMsg, setStatusMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [demoActive, setDemoActive] = useState(false);
  const [demoStepIdx, setDemoStepIdx] = useState<number>(0);
  const demoTimerRef = useRef<number | null>(null);

  const clearDemoTimer = () => {
    if (demoTimerRef.current !== null) {
      window.clearTimeout(demoTimerRef.current);
      demoTimerRef.current = null;
    }
  };

  useEffect(() => () => clearDemoTimer(), []);

  const exec = async (label: string, fn: () => Promise<void>) => {
    if (store.operatingMode === "hardware") {
      setStatusMsg({
        tone: "error",
        text: "Hardware Mode is active. Switch to Demo Mode (retroguard-demo-001) to run Virtual Arduino simulations.",
      });
      return false;
    }
    setStatusMsg(null);
    try {
      const ok = await store.runProtectedAction(fn);
      if (ok) setStatusMsg({ tone: "success", text: `${label} applied via backend API.` });
      return ok;
    } catch (err) {
      setStatusMsg({ tone: "error", text: err instanceof Error ? err.message : "Simulator API request failed." });
      return false;
    }
  };

  const runGuidedStep = async (idx: number) => {
    if (idx >= GUIDED_DEMO_STEPS.length) {
      setDemoActive(false);
      setStatusMsg({ tone: "success", text: "Guided demonstration completed and reset to Normal." });
      return;
    }
    setDemoStepIdx(idx);
    const step = GUIDED_DEMO_STEPS[idx];
    const ok = await exec(`Guided Demo (${step.label})`, async () => {
      await retroApi.startSimulator(store.deviceId, 1.5);
      await retroApi.setSimulatorScenario(store.deviceId, step.scenario);
    });
    if (!ok) {
      setDemoActive(false);
      return;
    }
    demoTimerRef.current = window.setTimeout(() => {
      runGuidedStep(idx + 1);
    }, 6500);
  };

  const handleStartGuidedDemo = () => {
    clearDemoTimer();
    setDemoActive(true);
    runGuidedStep(0);
  };

  const handleStopAndResetDemo = async () => {
    clearDemoTimer();
    setDemoActive(false);
    setDemoStepIdx(0);
    await exec("Reset to Normal", () =>
      retroApi.setSimulatorScenario(store.deviceId, "normal").then(() => undefined)
    );
  };

  const activeScenario = sim?.scenario ?? "normal";
  const isSimOnline = store.deviceStatus?.is_online ?? false;
  const scenarioHistory = store.simulatorCommands.filter((c) => c.command_type === "scenario").slice(0, 6);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xl font-extrabold text-slate-900">Virtual Arduino Laboratory</h2>
            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800">
              DEMO DATA PIPELINE
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Steers the Python Virtual Arduino Simulator over real Flask REST endpoints. No physical Arduino required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exec("Simulator Start", () => retroApi.startSimulator(store.deviceId, intervalSec).then(() => undefined))}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700 active:scale-95"
          >
            <Play className="h-3.5 w-3.5" /> Start
          </button>
          <button
            type="button"
            onClick={() => exec("Simulator Stop", () => retroApi.stopSimulator(store.deviceId).then(() => undefined))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 active:scale-95"
          >
            <Square className="h-3.5 w-3.5" /> Stop
          </button>
          <button
            type="button"
            onClick={handleStopAndResetDemo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Normal
          </button>
        </div>
      </div>

      {store.operatingMode === "hardware" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
          <div>
            <p className="font-bold">Hardware Mode Active ({store.deviceId}) — Simulator Controls Locked</p>
            <p className="mt-0.5">
              Simulator commands are strictly isolated from physical Arduino UNO R4 WiFi devices and cannot alter hardware data.
            </p>
          </div>
          <button
            type="button"
            onClick={() => store.switchOperatingMode("simulator")}
            className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-700"
          >
            Switch to Demo Mode
          </button>
        </div>
      )}

      {statusMsg && (
        <StatusBanner
          tone={statusMsg.tone}
          title={statusMsg.tone === "success" ? "Lab Synced" : "Lab Error"}
          message={statusMsg.text}
        />
      )}

      {/* Guided Demonstration Mode */}
      <section className="rg-card rg-surface-lavender p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-violet-600" />
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">Guided Project Demonstration Mode</h3>
              <p className="text-xs text-slate-600">
                Runs an interruptible backend walkthrough: Normal → Overcurrent → Overheating → Recovery.
              </p>
            </div>
          </div>
          {demoActive ? (
            <button
              type="button"
              onClick={handleStopAndResetDemo}
              className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Interrupt &amp; Reset
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartGuidedDemo}
              className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-violet-700"
            >
              Run Guided Demo
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
          {GUIDED_DEMO_STEPS.map((st, idx) => {
            const isCurrent = demoActive && demoStepIdx === idx;
            return (
              <div
                key={st.label}
                className={`rounded-xl border p-2.5 text-xs transition ${
                  isCurrent
                    ? "border-violet-400 bg-white ring-2 ring-violet-200"
                    : "border-violet-100 bg-white/75 text-slate-600"
                }`}
              >
                <p className="font-bold text-slate-900">{st.label}</p>
                <p className="mt-0.5 text-[11px]">{st.note}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Sensor Snapshot + Pipeline Visualization */}
      <section className="rg-card rg-surface-sky p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-800">
            Active Scenario:{" "}
            <span className="rounded-full bg-white px-2.5 py-0.5 font-mono-num text-blue-700 ring-1 ring-blue-200">
              {activeScenario}
            </span>
          </span>
          <div className="flex flex-wrap gap-3 font-mono-num text-[11px] text-slate-700">
            <span>V={reading?.voltage ?? "--"}</span>
            <span>A={reading?.current ?? "--"}</span>
            <span>T={reading?.temperature ?? "--"}°C</span>
            <span>Vib={reading?.vibration ?? "--"}g</span>
            <span className={isSimOnline ? "font-bold text-emerald-700" : "font-bold text-red-600"}>
              {isSimOnline ? "ONLINE" : "OFFLINE"}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 items-center gap-3 md:grid-cols-7">
          <div className="flex items-center gap-2 rounded-2xl border border-blue-100 bg-white p-3 md:col-span-2">
            <Cpu className="h-5 w-5 text-violet-600" />
            <div className="text-xs">
              <p className="font-bold text-slate-900">Virtual Arduino</p>
              <p className="text-[11px] text-slate-500">simulator/virtual_arduino.py</p>
            </div>
          </div>

          <div className="flex items-center justify-center">
            <motion.div
              animate={isSimOnline ? { x: [0, 6, 0], opacity: [0.5, 1, 0.5] } : undefined}
              transition={{ duration: 1.2, repeat: Infinity }}
            >
              <ArrowRight className="h-5 w-5 text-emerald-600" />
            </motion.div>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-blue-100 bg-white p-3 md:col-span-2">
            <Server className="h-5 w-5 text-blue-600" />
            <div className="text-xs">
              <p className="font-bold text-slate-900">Flask REST + AI</p>
              <p className="text-[11px] text-slate-500">POST /api/v1/telemetry</p>
            </div>
          </div>

          <div className="flex items-center justify-center">
            <motion.div
              animate={isSimOnline ? { x: [0, 6, 0], opacity: [0.5, 1, 0.5] } : undefined}
              transition={{ duration: 1.2, delay: 0.4, repeat: Infinity }}
            >
              <ArrowRight className="h-5 w-5 text-emerald-600" />
            </motion.div>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-blue-100 bg-white p-3">
            <Database className="h-5 w-5 text-emerald-600" />
            <div className="text-xs">
              <p className="font-bold text-slate-900">SQLite DB</p>
              <p className="text-[11px] text-slate-500">Persisted</p>
            </div>
          </div>
        </div>
      </section>

      {/* 13 Scenarios Grid */}
      <section className="rg-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-600" />
          <h3 className="font-display text-sm font-bold text-slate-900">Simulation Scenarios (13)</h3>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {SCENARIO_META.map((sc) => {
            const selected = activeScenario === sc.id;
            return (
              <motion.button
                key={sc.id}
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => exec(`Scenario '${sc.label}'`, () => retroApi.setSimulatorScenario(store.deviceId, sc.id).then(() => undefined))}
                className={`rounded-2xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                  selected
                    ? "border-emerald-400 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-200"
                    : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-slate-50"
                }`}
              >
                {sc.label}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Sensor Sliders, Scenario History & API Log */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rg-card min-w-0 p-5 lg:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-violet-600" />
              <h3 className="font-display text-sm font-bold text-slate-900">Manual Sensor Overrides</h3>
            </div>
            <button
              type="button"
              onClick={() =>
                exec("Clear Overrides", () =>
                  retroApi.controlSimulator(store.deviceId, { overrides: null }).then(() => undefined)
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3 w-3" /> Clear
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { label: "Voltage (V)", value: voltage, set: setVoltage, min: 0, max: 12, step: 0.1 },
              { label: "Current (A)", value: current, set: setCurrent, min: 0, max: 3, step: 0.05 },
              { label: "Temperature (°C)", value: temperature, set: setTemperature, min: 15, max: 85, step: 0.5 },
              { label: "Dynamic Vibration (g)", value: vibration, set: setVibration, min: 0, max: 1.5, step: 0.02 },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span>{s.label}</span>
                  <span className="font-mono-num text-blue-700">{s.value}</span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.value}
                  onChange={(e) => s.set(Number(e.target.value))}
                  className="mt-2 w-full accent-emerald-600"
                />
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600">Interval (s):</span>
              <input
                type="number"
                min="0.5"
                max="30"
                step="0.5"
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={
                  store.operatingMode === "hardware" ||
                  store.relayCommandState.status === "sending" ||
                  store.relayCommandState.status === "awaiting_simulator"
                }
                onClick={() =>
                  void store.setSimulatorRelay((sim?.relay_status ?? "ON") === "ON" ? "OFF" : "ON")
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Power className="h-3.5 w-3.5" />{" "}
                {store.relayCommandState.status === "sending" ||
                store.relayCommandState.status === "awaiting_simulator"
                  ? store.relayCommandState.targetRelay === "ON"
                    ? "Starting..."
                    : "Stopping..."
                  : `Relay: ${store.deviceStatus?.device?.last_relay_status ?? sim?.relay_status ?? "ON"}`}
              </button>
              <button
                type="button"
                onClick={() =>
                  exec("Apply Overrides & Interval", () =>
                    retroApi
                      .controlSimulator(store.deviceId, {
                        interval_seconds: intervalSec,
                        overrides: { voltage, current, temperature, vibration },
                      })
                      .then(() => undefined)
                  )
                }
                className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700"
              >
                Apply Overrides
              </button>
            </div>
          </div>
        </section>

        {/* Scenario History + API Log */}
        <section className="rg-card min-w-0 space-y-4 p-5 lg:col-span-6">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">Scenario History</h3>
            <div className="mt-2 space-y-1.5 text-xs">
              {scenarioHistory.length === 0 ? (
                <p className="text-slate-400">No scenario transitions recorded yet.</p>
              ) : (
                scenarioHistory.map((item) => (
                  <div key={item.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="font-medium text-slate-800">{item.note}</span>
                    <span className="font-mono-num text-[11px] text-slate-500">{formatTimestamp(item.issued_at, tz)}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">API Communication Log</h3>
            <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1 font-mono-num text-[11px]">
              {store.commLogs.length === 0 ? (
                <p className="py-4 text-center font-sans text-xs text-slate-400">
                  Issue any simulator or settings command to see live HTTP logs here.
                </p>
              ) : (
                store.commLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                  >
                    <div className="min-w-0 flex-1 truncate">
                      <span className="font-bold text-blue-700">{log.method}</span>{" "}
                      <span className="text-slate-700">{log.endpoint}</span>
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        log.status === "ERR" || Number(log.status) >= 400
                          ? "bg-red-100 text-red-700"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {log.status} • {formatShortTime(log.timestamp, tz)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
