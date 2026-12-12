import { useState } from "react";
import { motion } from "motion/react";
import { Power, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { MotorIllustration } from "../animations/MotorIllustration";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { retroApi } from "../services/api";
import { formatRelativeAge, formatTimestamp } from "../utils/formatters";

export function ControlPage({ store }: { store: RetroGuardStore }) {
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const device = store.deviceStatus?.device;
  const sim = store.simulatorState;
  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const simRelay = sim?.relay_status ?? "ON";

  const toggleDemoRelay = async (next: "ON" | "OFF") => {
    setFeedback(null);
    try {
      const ran = await store.runProtectedAction(async () => {
        await retroApi.controlSimulator(store.deviceId, { relay_status: next });
      });
      if (ran) {
        setFeedback({
          tone: "success",
          text: `Simulated relay command '${next}' sent to backend (/api/v1/simulator/control).`,
        });
      }
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof Error ? err.message : "Command failed." });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-extrabold text-slate-900">Appliance Status &amp; Control</h2>
        <p className="text-xs text-slate-500">
          Live reported relay/operating status and simulator-only demonstration controls.
        </p>
      </div>

      {/* Mandatory Safety Architecture Notice */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/85 px-4 py-3 text-xs text-amber-950">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div>
          <p className="font-bold">
            Physical Relay Switching Disabled (ALLOW_PHYSICAL_RELAY_CONTROL ={" "}
            {String(store.deviceStatus?.physical_relay_control_enabled ?? false)})
          </p>
          <p className="mt-0.5 leading-relaxed">
            Controls on this page apply strictly to the <strong>Virtual Arduino Simulator</strong>. Remote cloud servers
            must never substitute for local electrical protection, and automatic fault restarts are disabled. Physical
            hardware actuation requires separate electrical validation and instructor supervision.
          </p>
        </div>
      </div>

      {feedback && (
        <StatusBanner
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Simulator Command Applied" : "Command Error"}
          message={feedback.text}
        />
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rg-card rg-surface-mint flex flex-col items-center justify-center p-6 lg:col-span-5">
          <MotorIllustration
            operatingStatus={device?.last_operating_status || "OFFLINE"}
            relayStatus={device?.last_relay_status || "UNKNOWN"}
            vibrationG={store.latest?.reading?.vibration}
            temperatureC={store.latest?.reading?.temperature}
            size="lg"
          />
          <div className="mt-4 grid w-full grid-cols-2 gap-2 text-center text-xs">
            <div className="rounded-xl border border-emerald-100 bg-white/90 p-2.5">
              <p className="text-[10px] font-semibold text-slate-400 uppercase">Connectivity</p>
              <p className="mt-0.5 font-bold text-slate-900">
                {store.deviceStatus?.is_online ? "Online" : "Offline"}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-white/90 p-2.5">
              <p className="text-[10px] font-semibold text-slate-400 uppercase">Last Response</p>
              <p className="mt-0.5 font-bold text-slate-900">
                {formatRelativeAge(store.deviceStatus?.seconds_since_last_seen)}
              </p>
            </div>
          </div>
        </section>

        <section className="rg-card space-y-5 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-bold text-violet-800 uppercase">
                Simulation Control Only
              </span>
              <h3 className="mt-1 font-display text-base font-bold text-slate-900">
                Demo Appliance ON / OFF Switch
              </h3>
              <p className="text-xs text-slate-500">
                Updates simulated relay state in backend SQLite for the Virtual Arduino client.
              </p>
            </div>

            {/* Animated Interactive Switch */}
            <button
              type="button"
              onClick={() => toggleDemoRelay(simRelay === "ON" ? "OFF" : "ON")}
              aria-pressed={simRelay === "ON"}
              className={`relative flex h-11 w-24 items-center rounded-full p-1 transition-colors ${
                simRelay === "ON" ? "bg-emerald-500" : "bg-slate-300"
              }`}
            >
              <motion.span
                layout
                transition={{ type: "spring", stiffness: 500, damping: 32 }}
                className={`flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-sm ${
                  simRelay === "ON" ? "ml-auto text-emerald-600" : "mr-auto text-slate-500"
                }`}
              >
                <Power className="h-4 w-4" />
              </motion.span>
              <span className="pointer-events-none absolute inset-x-3 flex justify-between text-[10px] font-extrabold text-white">
                <span className={simRelay === "ON" ? "opacity-100" : "opacity-0"}>ON</span>
                <span className={simRelay === "OFF" ? "opacity-100 text-slate-700" : "opacity-0"}>OFF</span>
              </span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => toggleDemoRelay("ON")}
              className={`rounded-2xl border px-4 py-3 text-xs font-bold transition active:scale-98 ${
                simRelay === "ON"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Demo Power ON
            </button>
            <button
              type="button"
              onClick={() => toggleDemoRelay("OFF")}
              className={`rounded-2xl border px-4 py-3 text-xs font-bold transition active:scale-98 ${
                simRelay === "OFF"
                  ? "border-slate-400 bg-slate-100 text-slate-900"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Demo Power OFF
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Future Physical Hardware Command Contract
            </div>
            <p className="mt-1">
              Endpoint <code className="rounded bg-white px-1.5 py-0.5 font-mono-num">POST /api/v1/devices/{store.deviceId}/relay</code>{" "}
              is reserved and locked (<code className="rounded bg-white px-1.5 py-0.5 font-mono-num">403 PHYSICAL_CONTROL_DISABLED</code>)
              until physical relay opto-isolation and safety interlocks are validated.
            </p>
          </div>
        </section>
      </div>

      {/* Command History */}
      <section className="rg-card p-5">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-slate-600" />
          <h3 className="font-display text-sm font-bold text-slate-900">Simulator Command History</h3>
        </div>

        {store.simulatorCommands.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">No simulator commands issued yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">Command</th>
                  <th className="py-2 pr-4">Target</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {store.simulatorCommands.slice(0, 12).map((cmd) => (
                  <tr key={cmd.id}>
                    <td className="py-2 pr-4 font-mono-num text-slate-500">{formatTimestamp(cmd.issued_at, tz)}</td>
                    <td className="py-2 pr-4 font-semibold text-slate-900">{cmd.command_type}</td>
                    <td className="py-2 pr-4">
                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                        {cmd.target_mode}
                      </span>
                    </td>
                    <td className="py-2 pr-4 text-emerald-700 font-semibold">{cmd.status}</td>
                    <td className="py-2 text-slate-600">{cmd.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
