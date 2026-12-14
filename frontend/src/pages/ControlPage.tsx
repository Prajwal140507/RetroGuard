import { useEffect } from "react";
import { motion } from "motion/react";
import { CheckCircle2, Clock, Loader2, Power, RefreshCw, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { MotorIllustration } from "../animations/MotorIllustration";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { formatRelativeAge, formatTimestamp } from "../utils/formatters";

export function ControlPage({ store }: { store: RetroGuardStore }) {
  const device = store.deviceStatus?.device;
  const sim = store.simulatorState;
  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const confirmedRelay = device?.last_relay_status ?? sim?.relay_status ?? "UNKNOWN";
  const simRelay = sim?.relay_status ?? "ON";
  const isHardwareMode = store.operatingMode === "hardware" || device?.source_type === "hardware";
  const cmdState = store.relayCommandState;
  const hwDryRunState = store.hardwareDryRunState;
  const latestHwCmd = store.latestHardwareRelayCommand;
  const isBusy = cmdState.status === "sending" || cmdState.status === "awaiting_simulator";
  const isHwDryRunBusy = hwDryRunState.status === "sending" || hwDryRunState.status === "awaiting_ack";
  const physicalEnabled =
    !store.isCachedFallback &&
    Boolean(
      store.deviceStatus?.physical_relay_control_enabled ??
        store.backendHealth?.physical_relay_control_enabled
    );

  useEffect(() => {
    void store.refreshNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.deviceId]);
  const hwLatestReading = store.latest?.reading;
  const hwOperatingStatus = device?.last_operating_status ?? "OFFLINE";
  const hwLoadLabel =
    hwLatestReading?.current !== null && hwLatestReading?.current !== undefined
      ? `${hwOperatingStatus} (${hwLatestReading.current.toFixed(3)} A • ${(hwLatestReading.power_w ?? 0).toFixed(2)} W)`
      : hwOperatingStatus;
  const isHwVisualOn = physicalEnabled
    ? latestHwCmd?.command_mode === "physical" &&
      (latestHwCmd.status === "acknowledged" || latestHwCmd.status === "confirmed") &&
      latestHwCmd.requested_state === "ON"
    : isHwDryRunBusy && hwDryRunState.targetState
      ? hwDryRunState.targetState === "ON"
      : latestHwCmd?.command_mode === "dry_run" &&
        (latestHwCmd.status === "acknowledged" || latestHwCmd.status === "confirmed") &&
        latestHwCmd.requested_state === "ON";
  const displayTarget = cmdState.targetRelay ?? simRelay;
  const isVisualOn = isHardwareMode ? isHwVisualOn : displayTarget === "ON";
  const reducedMotion = store.settings?.reduced_motion ?? false;

  const toggleDemoRelay = async (next: "ON" | "OFF") => {
    if (isBusy) return;
    await store.setSimulatorRelay(next);
  };

  const triggerHardwareDryRun = async (next: "ON" | "OFF") => {
    if (isHwDryRunBusy) return;
    await store.sendHardwareDryRunRelay(next);
  };

  const triggerHardwarePhysical = async (next: "ON" | "OFF", emergencyStop = false) => {
    if (!physicalEnabled) return;
    await store.sendHardwarePhysicalRelay(next, emergencyStop);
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
      <div
        className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
          physicalEnabled
            ? "border-emerald-200 bg-emerald-50/85 text-emerald-950"
            : "border-amber-200 bg-amber-50/85 text-amber-950"
        }`}
      >
        <div className="flex items-start gap-3">
          {physicalEnabled ? (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          )}
          <div>
            <p className="font-bold">
              {physicalEnabled
                ? `Instructor-Authorized Physical Control Armed (ALLOW_PHYSICAL_RELAY_CONTROL = true)`
                : `Physical Relay Switching Disabled (ALLOW_PHYSICAL_RELAY_CONTROL = ${String(physicalEnabled)})`}
            </p>
            <p className="mt-0.5 leading-relaxed">
              {physicalEnabled
                ? "Backend authorization verified. Use Physical Motor ON/OFF or Emergency OFF below; local Arduino thermal/overcurrent cutoffs and 60s network watchdog stay active."
                : "Automatic polling checks backend authorization every ~2.5s without needing a page reload. Demo controls stay isolated to the Virtual Arduino Simulator."}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void store.refreshNow()}
          disabled={store.isSyncing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${store.isSyncing ? "animate-spin text-blue-600" : "text-slate-500"}`} />
          {store.isSyncing ? "Syncing..." : "Sync Status"}
        </button>
      </div>

      {isHardwareMode && hwDryRunState.message && (
        <StatusBanner
          tone={hwDryRunState.tone === "error" ? "error" : hwDryRunState.tone === "success" ? "success" : "info"}
          title={
            hwDryRunState.status === "sending"
              ? `Queuing Dry-Run ${hwDryRunState.targetState}...`
              : hwDryRunState.status === "awaiting_ack"
                ? "Awaiting UNO R4 WiFi Dry-Run ACK..."
                : hwDryRunState.tone === "error"
                  ? "Dry-Run Command Issue"
                  : hwDryRunState.tone === "success"
                    ? "Dry-Run Acknowledged (D5 Actuation Disabled)"
                    : "Dry-Run Command Queued"
          }
          message={hwDryRunState.message}
        />
      )}

      {!isHardwareMode && cmdState.message && (
        <StatusBanner
          tone={cmdState.tone === "error" ? "error" : cmdState.tone === "success" ? "success" : "info"}
          title={
            cmdState.status === "sending"
              ? cmdState.targetRelay === "ON"
                ? "Starting Simulated Motor..."
                : "Stopping Simulated Motor..."
              : cmdState.status === "awaiting_simulator"
                ? "Synchronizing Virtual Arduino..."
                : cmdState.tone === "error"
                  ? "Command Failed — Previous State Restored"
                  : "Simulator State Confirmed"
          }
          message={cmdState.message}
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
              <p className="text-[10px] font-semibold text-slate-400 uppercase">Confirmed Motor Relay</p>
              <p className="mt-0.5 font-bold text-slate-900">
                {isBusy ? `${confirmedRelay} (${cmdState.targetRelay === "ON" ? "Starting..." : "Stopping..."})` : confirmedRelay}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-emerald-100 bg-white/90 p-2">
              <p className="text-[10px] font-semibold text-slate-400 uppercase">
                Last Response: <span className="font-bold text-slate-800">{formatRelativeAge(store.deviceStatus?.seconds_since_last_seen)}</span>
                {cmdState.lastLatencyMs !== null ? ` • Last sync: ${cmdState.lastLatencyMs} ms` : ""}
              </p>
            </div>
          </div>
        </section>

        <section className="rg-card space-y-5 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                  isHardwareMode
                    ? physicalEnabled
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-sky-100 text-sky-800"
                    : "bg-violet-100 text-violet-800"
                }`}
              >
                {isHardwareMode
                  ? physicalEnabled
                    ? "Hardware Control Armed (Supervised)"
                    : "Dry-Run Mode Only (D5 Locked)"
                  : "Simulation Control Only"}
              </span>
              <h3 className="mt-1 font-display text-base font-bold text-slate-900">
                {isHardwareMode
                  ? physicalEnabled
                    ? "Physical DC Motor ON / OFF Switch"
                    : "Hardware ON / OFF Switch (Dry-Run Only)"
                  : "Demo Appliance ON / OFF Switch"}
              </h3>
              <p className="text-xs text-slate-500">
                {isHardwareMode
                  ? physicalEnabled
                    ? "Authenticated operator control for retroguard-hw-001. Commanded state and INA219 load readings are tracked separately."
                    : "Physical GPIO actuation on D5 stays locked OFF pending instructor authorization. This switch queues non-actuating dry-run commands to retroguard-hw-001."
                  : "Updates simulated relay state in backend database for the Virtual Arduino client."}
              </p>
            </div>

            {/* Lightweight GPU-Composited Interactive Switch */}
            <div className="flex flex-col items-end gap-1.5">
              <button
                type="button"
                disabled={isHardwareMode ? isHwDryRunBusy : isBusy}
                aria-busy={isHardwareMode ? isHwDryRunBusy : isBusy}
                aria-label={
                  isHardwareMode
                    ? physicalEnabled
                      ? `Toggle physical DC motor ${isVisualOn ? "OFF" : "ON"}`
                      : `Toggle non-actuating dry-run test ${isVisualOn ? "OFF" : "ON"} (D5 actuation disabled)`
                    : isBusy
                      ? displayTarget === "ON"
                        ? "Starting simulated appliance"
                        : "Stopping simulated appliance"
                      : `Toggle simulated appliance ${isVisualOn ? "OFF" : "ON"}`
                }
                onClick={() =>
                  isHardwareMode
                    ? physicalEnabled
                      ? triggerHardwarePhysical(isVisualOn ? "OFF" : "ON", false)
                      : triggerHardwareDryRun(isVisualOn ? "OFF" : "ON")
                    : toggleDemoRelay(isVisualOn ? "OFF" : "ON")
                }
                aria-pressed={isVisualOn}
                className={`relative flex h-11 w-24 items-center rounded-full p-1 transition-colors duration-150 disabled:cursor-not-allowed ${
                  (isHardwareMode ? isHwDryRunBusy : isBusy)
                    ? "bg-blue-500 ring-2 ring-blue-300 ring-offset-1"
                    : isHardwareMode && !physicalEnabled
                      ? isVisualOn
                        ? "bg-sky-600"
                        : "bg-slate-300"
                      : isVisualOn
                        ? "bg-emerald-500"
                        : "bg-slate-300"
                }`}
              >
                <motion.span
                  initial={false}
                  animate={{ x: isVisualOn ? 52 : 0 }}
                  transition={
                    reducedMotion ? { duration: 0.01 } : { type: "spring", stiffness: 520, damping: 34 }
                  }
                  className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-sm ${
                    (isHardwareMode ? isHwDryRunBusy : isBusy)
                      ? "text-blue-600"
                      : isHardwareMode && !physicalEnabled
                        ? isVisualOn
                          ? "text-sky-600"
                          : "text-slate-500"
                        : isVisualOn
                          ? "text-emerald-600"
                          : "text-slate-500"
                  }`}
                >
                  {(isHardwareMode ? isHwDryRunBusy : isBusy) ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Power className="h-4 w-4" />
                  )}
                </motion.span>
                <span className="pointer-events-none absolute inset-x-3 flex justify-between text-[10px] font-extrabold text-white">
                  <span className={isVisualOn ? "opacity-100" : "opacity-0"}>ON</span>
                  <span className={!isVisualOn ? "opacity-100 text-slate-700" : "opacity-0"}>OFF</span>
                </span>
              </button>
              <span className="text-[11px] font-semibold text-slate-600" aria-live="polite">
                {isHardwareMode
                  ? physicalEnabled
                    ? isHwDryRunBusy
                      ? `Commanding ${hwDryRunState.targetState}...`
                      : `Relay Sense: ${confirmedRelay}`
                    : isHwDryRunBusy
                      ? `Dry-Run ${hwDryRunState.targetState}...`
                      : latestHwCmd?.command_mode === "dry_run" &&
                          (latestHwCmd.status === "acknowledged" || latestHwCmd.status === "confirmed")
                        ? `Dry-Run ACK: ${latestHwCmd.requested_state} (D5 OFF)`
                        : "Dry-Run Ready (D5 OFF)"
                  : cmdState.status === "sending"
                    ? displayTarget === "ON"
                      ? "Starting..."
                      : "Stopping..."
                    : cmdState.status === "awaiting_simulator"
                      ? "Confirming with simulator..."
                      : `Confirmed: ${confirmedRelay}`}
              </span>
            </div>
          </div>

          {isHardwareMode ? (
            <div className="space-y-4">
              {/* Physical control buttons (gated until instructor sign-off) */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={!physicalEnabled || isHwDryRunBusy}
                  onClick={() => triggerHardwarePhysical("ON", false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Power className="h-3.5 w-3.5" /> Physical Motor ON
                </button>
                <button
                  type="button"
                  disabled={!physicalEnabled || isHwDryRunBusy}
                  onClick={() => triggerHardwarePhysical("OFF", false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Power className="h-3.5 w-3.5" /> Physical Motor OFF
                </button>
                <button
                  type="button"
                  disabled={!physicalEnabled}
                  onClick={() => triggerHardwarePhysical("OFF", true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Emergency OFF
                </button>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 uppercase">
                      Phase 9G / 9H Command &amp; Load Verification
                    </span>
                    <h4 className="mt-1 font-display text-sm font-bold text-slate-900">
                      Hardware Dry-Run Test &amp; State Separation
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Commanded GPIO state, Arduino acknowledgement, INA219 motor load verification, and physical relay contact confirmation are tracked independently.
                    </p>
                  </div>
                  {hwDryRunState.lastLatencyMs !== null && (
                    <span className="rounded-full bg-white px-2.5 py-1 font-mono-num text-[11px] font-semibold text-slate-700 ring-1 ring-emerald-200">
                      {hwDryRunState.lastLatencyMs} ms
                    </span>
                  )}
                </div>

                {/* Distinct Requested / Acknowledged / INA219 Load / Physically Confirmed states */}
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-emerald-100 bg-white p-3">
                    <p className="text-[10px] font-semibold text-slate-400 uppercase">1. Commanded State</p>
                    <p className="mt-1 font-display text-sm font-bold text-slate-900">
                      {latestHwCmd ? `${latestHwCmd.requested_state} (${latestHwCmd.status})` : "None"}
                    </p>
                    <p className="mt-0.5 font-mono-num text-[10px] text-slate-500">
                      {latestHwCmd ? latestHwCmd.command_id : "No request queued"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-100 bg-white p-3">
                    <p className="text-[10px] font-semibold text-slate-400 uppercase">2. Arduino ACK</p>
                    <p className="mt-1 flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                      {latestHwCmd?.status === "acknowledged" || latestHwCmd?.status === "confirmed" ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          {latestHwCmd.requested_state} ({latestHwCmd.command_mode})
                        </>
                      ) : latestHwCmd?.status === "expired" ? (
                        <span className="text-amber-700">Expired (TTL)</span>
                      ) : latestHwCmd ? (
                        <>
                          <Clock className="h-4 w-4 text-blue-600" />
                          {latestHwCmd.status}
                        </>
                      ) : (
                        "Awaiting test"
                      )}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      {latestHwCmd?.acknowledged_at
                        ? formatTimestamp(latestHwCmd.acknowledged_at, tz)
                        : "D5 actuation = false"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-sky-100 bg-white p-3">
                    <p className="text-[10px] font-semibold text-slate-400 uppercase">3. INA219 Motor Load</p>
                    <p className="mt-1 font-display text-xs font-bold text-slate-900">{hwLoadLabel}</p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Current flow check (not contact sense)
                    </p>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <p className="text-[10px] font-semibold text-amber-800 uppercase">4. Relay Contact Sense</p>
                    <p className="mt-1 font-display text-sm font-bold text-amber-900">
                      {latestHwCmd?.physical_confirmed_state ?? confirmedRelay}
                    </p>
                    <p className="mt-0.5 text-[10px] text-amber-700">
                      {physicalEnabled ? "Contact feedback state" : "GPIO switching locked OFF"}
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isHwDryRunBusy}
                    onClick={() => triggerHardwareDryRun("ON")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-emerald-300 bg-white px-4 py-3 text-xs font-bold text-emerald-800 shadow-xs transition hover:bg-emerald-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isHwDryRunBusy && hwDryRunState.targetState === "ON" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Power className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    {isHwDryRunBusy && hwDryRunState.targetState === "ON"
                      ? "Testing Dry-Run ON..."
                      : "Send Dry-Run ON (No Actuation)"}
                  </button>
                  <button
                    type="button"
                    disabled={isHwDryRunBusy}
                    onClick={() => triggerHardwareDryRun("OFF")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-300 bg-white px-4 py-3 text-xs font-bold text-slate-800 shadow-xs transition hover:bg-slate-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isHwDryRunBusy && hwDryRunState.targetState === "OFF" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Power className="h-3.5 w-3.5 text-slate-600" />
                    )}
                    {isHwDryRunBusy && hwDryRunState.targetState === "OFF"
                      ? "Testing Dry-Run OFF..."
                      : "Send Dry-Run OFF (No Actuation)"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isHardwareMode || isBusy}
                onClick={() => toggleDemoRelay("ON")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-2xl border px-4 py-3 text-xs font-bold transition active:scale-98 disabled:cursor-not-allowed disabled:opacity-60 ${
                  confirmedRelay === "ON" && !isBusy
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {isBusy && displayTarget === "ON" && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
                {isBusy && displayTarget === "ON" ? "Starting..." : "Demo Power ON"}
              </button>
              <button
                type="button"
                disabled={isHardwareMode || isBusy}
                onClick={() => toggleDemoRelay("OFF")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-2xl border px-4 py-3 text-xs font-bold transition active:scale-98 disabled:cursor-not-allowed disabled:opacity-60 ${
                  confirmedRelay === "OFF" && !isBusy
                    ? "border-slate-400 bg-slate-100 text-slate-900"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {isBusy && displayTarget === "OFF" && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
                {isBusy && displayTarget === "OFF" ? "Stopping..." : "Demo Power OFF"}
              </button>
            </div>
          )}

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
          <h3 className="font-display text-sm font-bold text-slate-900">
            {isHardwareMode ? "Hardware Dry-Run Command Audit" : "Simulator Command History"}
          </h3>
        </div>

        {isHardwareMode ? (
          store.hardwareRelayCommands.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              No hardware dry-run commands issued yet. Use the Dry-Run test buttons above to test app-to-Arduino delivery safely.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 pr-4">Time</th>
                    <th className="py-2 pr-4">Command ID</th>
                    <th className="py-2 pr-4">Requested</th>
                    <th className="py-2 pr-4">Mode</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Physically Confirmed</th>
                    <th className="py-2">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {store.hardwareRelayCommands.slice(0, 12).map((cmd) => (
                    <tr key={cmd.command_id}>
                      <td className="py-2 pr-4 font-mono-num text-slate-500">{formatTimestamp(cmd.issued_at, tz)}</td>
                      <td className="py-2 pr-4 font-mono-num text-slate-700">{cmd.command_id}</td>
                      <td className="py-2 pr-4 font-bold text-slate-900">{cmd.requested_state}</td>
                      <td className="py-2 pr-4">
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          {cmd.command_mode}
                        </span>
                      </td>
                      <td className="py-2 pr-4 font-semibold text-slate-800">{cmd.status}</td>
                      <td className="py-2 pr-4 font-semibold text-amber-800">{cmd.physical_confirmed_state}</td>
                      <td className="py-2 text-slate-600">{cmd.ack_note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : store.simulatorCommands.length === 0 ? (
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
