import { useEffect, useState, type FormEvent } from "react";
import { Save, Server, ShieldCheck } from "lucide-react";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import {
  getConfiguredApiBaseUrl,
  getDefaultApiBaseUrl,
  retroApi,
  setConfiguredApiBaseUrl,
} from "../services/api";

export function SettingsPage({ store }: { store: RetroGuardStore }) {
  const s = store.settings;

  const [apiUrl, setApiUrl] = useState(getConfiguredApiBaseUrl());
  const [deviceIdInput, setDeviceIdInput] = useState(store.deviceId);
  const [applianceName, setApplianceName] = useState(s?.appliance_name ?? "DC Motor Demo Unit");
  const [tariff, setTariff] = useState(s?.tariff_inr_per_kwh ?? 7.5);
  const [overvoltage, setOvervoltage] = useState(s?.thresholds.overvoltage_v ?? 5.6);
  const [undervoltage, setUndervoltage] = useState(s?.thresholds.undervoltage_v ?? 4.3);
  const [overcurrent, setOvercurrent] = useState(s?.thresholds.overcurrent_a ?? 0.85);
  const [overtemp, setOvertemp] = useState(s?.thresholds.overtemperature_c ?? 45.0);
  const [vibWarn, setVibWarn] = useState(s?.thresholds.vibration_warning_g ?? 0.25);
  const [vibCrit, setVibCrit] = useState(s?.thresholds.vibration_critical_g ?? 0.5);
  const [offlineTimeout, setOfflineTimeout] = useState(s?.offline_timeout_seconds ?? 20);
  const [refreshMs, setRefreshMs] = useState(s?.data_refresh_interval_ms ?? 2000);
  const [notificationsEnabled, setNotificationsEnabled] = useState(s?.notifications_enabled ?? true);
  const [reducedMotion, setReducedMotion] = useState(s?.reduced_motion ?? false);
  const [demoMode, setDemoMode] = useState(s?.demo_mode ?? true);
  const [timezone, setTimezone] = useState(s?.timezone ?? "Asia/Kolkata");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    setDeviceIdInput(store.deviceId);
  }, [store.deviceId]);

  useEffect(() => {
    if (!s) return;
    setApplianceName(s.appliance_name);
    setTariff(s.tariff_inr_per_kwh);
    setOvervoltage(s.thresholds.overvoltage_v);
    setUndervoltage(s.thresholds.undervoltage_v);
    setOvercurrent(s.thresholds.overcurrent_a);
    setOvertemp(s.thresholds.overtemperature_c);
    setVibWarn(s.thresholds.vibration_warning_g);
    setVibCrit(s.thresholds.vibration_critical_g);
    setOfflineTimeout(s.offline_timeout_seconds);
    setRefreshMs(s.data_refresh_interval_ms);
    setNotificationsEnabled(s.notifications_enabled);
    setReducedMotion(s.reduced_motion);
    setDemoMode(s.demo_mode);
    setTimezone(s.timezone);
  }, [s]);

  const handleSaveBackendUrl = () => {
    setConfiguredApiBaseUrl(apiUrl);
    if (deviceIdInput.trim()) {
      store.setDeviceId(deviceIdInput.trim());
    }
    store.refreshNow();
    setFeedback({ tone: "success", text: `Client connection updated (${getConfiguredApiBaseUrl()}).` });
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const ok = await store.runProtectedAction(async () => {
        await retroApi.updateSettings({
          device_id: store.deviceId,
          appliance_name: applianceName,
          tariff_inr_per_kwh: tariff,
          offline_timeout_seconds: offlineTimeout,
          data_refresh_interval_ms: refreshMs,
          notifications_enabled: notificationsEnabled,
          reduced_motion: reducedMotion,
          demo_mode: demoMode,
          timezone,
          thresholds: {
            overvoltage_v: overvoltage,
            undervoltage_v: undervoltage,
            overcurrent_a: overcurrent,
            overtemperature_c: overtemp,
            vibration_warning_g: vibWarn,
            vibration_critical_g: vibCrit,
          },
        });
      });
      if (ok) {
        setFeedback({ tone: "success", text: "Settings and demonstration thresholds persisted to database." });
      }
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof Error ? err.message : "Failed to save settings." });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-extrabold text-slate-900">Settings &amp; Configuration</h2>
        <p className="text-xs text-slate-500">
          Configure demonstration thresholds, tariff, refresh interval, reduced-motion accessibility, and API endpoint.
        </p>
      </div>

      {feedback && (
        <StatusBanner
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Saved" : "Validation Error"}
          message={feedback.text}
        />
      )}

      {/* Client Backend Connection */}
      <section className="rg-card p-5">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-blue-600" />
          <h3 className="font-display text-sm font-bold text-slate-900">Backend Connection &amp; Device Identity</h3>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">API Base URL</label>
            <input
              type="url"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
            <p className="mt-1 text-[11px] text-slate-400">Default: {getDefaultApiBaseUrl()}</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Active Device ID</label>
            <input
              type="text"
              value={deviceIdInput}
              onChange={(e) => setDeviceIdInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => store.switchOperatingMode("simulator")}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                store.operatingMode === "simulator"
                  ? "bg-violet-600 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Use Demo Mode (retroguard-demo-001)
            </button>
            <button
              type="button"
              onClick={() => store.switchOperatingMode("hardware")}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                store.operatingMode === "hardware"
                  ? "bg-emerald-600 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Use Hardware Mode (retroguard-hw-001)
            </button>
          </div>
          <button
            type="button"
            onClick={handleSaveBackendUrl}
            className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
          >
            Apply Connection Settings
          </button>
        </div>
      </section>

      {/* Persisted Device & Threshold Settings */}
      <form onSubmit={handleSaveSettings} className="rg-card space-y-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Appliance, Tariff &amp; Demonstration Thresholds
          </h3>
          <span className="text-[11px] text-slate-500">
            Configurable demonstration thresholds (not universal safety limits)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Appliance Name</label>
            <input
              type="text"
              value={applianceName}
              onChange={(e) => setApplianceName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Electricity Tariff (₹/kWh)</label>
            <input
              type="number"
              step="0.1"
              value={tariff}
              onChange={(e) => setTariff(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Display Timezone</label>
            <input
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Overvoltage Threshold (V)</label>
            <input
              type="number"
              step="0.1"
              value={overvoltage}
              onChange={(e) => setOvervoltage(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Undervoltage Threshold (V)</label>
            <input
              type="number"
              step="0.1"
              value={undervoltage}
              onChange={(e) => setUndervoltage(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Overcurrent Threshold (A)</label>
            <input
              type="number"
              step="0.05"
              value={overcurrent}
              onChange={(e) => setOvercurrent(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Overheating Threshold (°C)</label>
            <input
              type="number"
              step="0.5"
              value={overtemp}
              onChange={(e) => setOvertemp(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Vibration Warning (g RMS)</label>
            <input
              type="number"
              step="0.01"
              value={vibWarn}
              onChange={(e) => setVibWarn(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Vibration Critical (g RMS)</label>
            <input
              type="number"
              step="0.01"
              value={vibCrit}
              onChange={(e) => setVibCrit(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Offline Timeout (seconds)</label>
            <input
              type="number"
              min="5"
              max="600"
              value={offlineTimeout}
              onChange={(e) => setOfflineTimeout(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Refresh Interval (ms)</label>
            <input
              type="number"
              min="1000"
              max="30000"
              step="500"
              value={refreshMs}
              onChange={(e) => setRefreshMs(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div className="flex items-end">
            <div className="w-full rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              Theme: Bright Light Default
            </div>
          </div>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { label: "Alert Notifications Enabled", checked: notificationsEnabled, set: setNotificationsEnabled },
            { label: "Reduced Motion Accessibility", checked: reducedMotion, set: setReducedMotion },
            { label: "Demo Mode Indicators", checked: demoMode, set: setDemoMode },
          ].map((item) => (
            <label
              key={item.label}
              className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs font-semibold text-slate-700"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.set(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              Version {s?.application_version || "1.0.0"} • {s?.institution || "NIE Mysuru"}
            </span>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
          >
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        </div>
      </form>
    </div>
  );
}
