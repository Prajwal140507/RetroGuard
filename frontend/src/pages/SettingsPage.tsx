import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, RotateCcw, Save, Server, ShieldCheck } from "lucide-react";
import { StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import {
  getConfiguredApiBaseUrl,
  getDefaultApiBaseUrl,
  retroApi,
  setConfiguredApiBaseUrl,
} from "../services/api";
import type { AppSettings } from "../types/retroguard";

interface SettingsDraft {
  appliance_name: string;
  tariff_inr_per_kwh: string;
  overvoltage_v: string;
  undervoltage_v: string;
  overcurrent_a: string;
  idle_current_threshold_a: string;
  overtemperature_c: string;
  vibration_warning_g: string;
  vibration_critical_g: string;
  offline_timeout_seconds: string;
  data_refresh_interval_ms: string;
  notifications_enabled: boolean;
  reduced_motion: boolean;
  demo_mode: boolean;
  timezone: string;
}

function toDraft(s: AppSettings): SettingsDraft {
  return {
    appliance_name: s.appliance_name,
    tariff_inr_per_kwh: String(s.tariff_inr_per_kwh),
    overvoltage_v: String(s.thresholds.overvoltage_v),
    undervoltage_v: String(s.thresholds.undervoltage_v),
    overcurrent_a: String(s.thresholds.overcurrent_a),
    idle_current_threshold_a: String(s.thresholds.idle_current_threshold_a ?? 0.05),
    overtemperature_c: String(s.thresholds.overtemperature_c),
    vibration_warning_g: String(s.thresholds.vibration_warning_g),
    vibration_critical_g: String(s.thresholds.vibration_critical_g),
    offline_timeout_seconds: String(s.offline_timeout_seconds),
    data_refresh_interval_ms: String(s.data_refresh_interval_ms),
    notifications_enabled: s.notifications_enabled,
    reduced_motion: s.reduced_motion,
    demo_mode: s.demo_mode,
    timezone: s.timezone,
  };
}

function countDirtyFields(a: SettingsDraft | null, b: SettingsDraft | null): number {
  if (!a || !b) return 0;
  let diffs = 0;
  (Object.keys(a) as Array<keyof SettingsDraft>).forEach((key) => {
    if (a[key] !== b[key]) diffs += 1;
  });
  return diffs;
}

function parseFiniteNumber(raw: string, label: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} cannot be empty.`);
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${label} must be a valid number.`);
  }
  return parsed;
}

export function SettingsPage({ store }: { store: RetroGuardStore }) {
  const serverSettings =
    store.settings && store.settings.device_id === store.deviceId ? store.settings : null;

  const [apiUrl, setApiUrl] = useState(getConfiguredApiBaseUrl());
  const [deviceIdInput, setDeviceIdInput] = useState(store.deviceId);
  const [baselineDraft, setBaselineDraft] = useState<SettingsDraft | null>(() =>
    serverSettings ? toDraft(serverSettings) : null
  );
  const [draft, setDraft] = useState<SettingsDraft | null>(() =>
    serverSettings ? toDraft(serverSettings) : null
  );
  const hydratedDeviceRef = useRef<string | null>(serverSettings?.device_id ?? null);
  const confirmedSaveRef = useRef<AppSettings | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const dirtyCount = useMemo(() => countDirtyFields(draft, baselineDraft), [draft, baselineDraft]);
  const hasUnsavedChanges = dirtyCount > 0;

  useEffect(() => {
    setDeviceIdInput(store.deviceId);
    setFeedback(null);
  }, [store.deviceId]);

  useEffect(() => {
    if (!serverSettings) {
      if (hydratedDeviceRef.current && hydratedDeviceRef.current !== store.deviceId) {
        hydratedDeviceRef.current = null;
        setBaselineDraft(null);
        setDraft(null);
      }
      return;
    }

    const deviceChanged = hydratedDeviceRef.current !== serverSettings.device_id;
    const next = toDraft(serverSettings);
    if (deviceChanged || !baselineDraft || !draft) {
      hydratedDeviceRef.current = serverSettings.device_id;
      setBaselineDraft(next);
      setDraft(next);
      return;
    }

    // If a queued protected save after sign-in matched our draft, mark synced cleanly.
    if (hasUnsavedChanges && countDirtyFields(draft, next) === 0) {
      setBaselineDraft(next);
      return;
    }

    // Never overwrite unsaved user edits during background dashboard/analytics polling.
    if (!hasUnsavedChanges && countDirtyFields(next, baselineDraft) > 0) {
      setBaselineDraft(next);
      setDraft(next);
    }
  }, [serverSettings, store.deviceId, baselineDraft, draft, hasUnsavedChanges]);

  const updateField = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => {
    setFeedback(null);
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleSaveBackendUrl = () => {
    setConfiguredApiBaseUrl(apiUrl);
    if (deviceIdInput.trim()) {
      store.setDeviceId(deviceIdInput.trim());
    }
    void store.refreshNow();
    setFeedback({ tone: "success", text: `Client connection updated (${getConfiguredApiBaseUrl()}).` });
  };

  const handleCancelChanges = () => {
    setFeedback(null);
    if (serverSettings) {
      const fresh = toDraft(serverSettings);
      setBaselineDraft(fresh);
      setDraft(fresh);
    } else if (baselineDraft) {
      setDraft(baselineDraft);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setFeedback(null);

    let payload: Record<string, unknown>;
    try {
      const applianceName = draft.appliance_name.trim();
      if (!applianceName) {
        throw new Error("Appliance Name cannot be empty.");
      }
      const timezone = draft.timezone.trim();
      if (!timezone) {
        throw new Error("Display Timezone cannot be empty.");
      }

      const tariff = parseFiniteNumber(draft.tariff_inr_per_kwh, "Electricity Tariff");
      const overvoltage = parseFiniteNumber(draft.overvoltage_v, "Overvoltage Threshold");
      const undervoltage = parseFiniteNumber(draft.undervoltage_v, "Undervoltage Threshold");
      const overcurrent = parseFiniteNumber(draft.overcurrent_a, "Overcurrent Threshold");
      const idleCurrent = parseFiniteNumber(draft.idle_current_threshold_a, "Idle Current Cutoff");
      const overtemp = parseFiniteNumber(draft.overtemperature_c, "Overheating Threshold");
      const vibWarn = parseFiniteNumber(draft.vibration_warning_g, "Vibration Warning");
      const vibCrit = parseFiniteNumber(draft.vibration_critical_g, "Vibration Critical");
      const offlineTimeout = Math.round(parseFiniteNumber(draft.offline_timeout_seconds, "Offline Timeout"));
      const refreshMs = Math.round(parseFiniteNumber(draft.data_refresh_interval_ms, "Refresh Interval"));

      if (undervoltage >= overvoltage) {
        throw new Error("Undervoltage Threshold must be less than Overvoltage Threshold.");
      }
      if (vibWarn >= vibCrit) {
        throw new Error("Vibration Warning must be less than Vibration Critical.");
      }

      payload = {
        device_id: store.deviceId,
        appliance_name: applianceName,
        tariff_inr_per_kwh: tariff,
        offline_timeout_seconds: offlineTimeout,
        data_refresh_interval_ms: refreshMs,
        notifications_enabled: draft.notifications_enabled,
        reduced_motion: draft.reduced_motion,
        demo_mode: draft.demo_mode,
        timezone,
        thresholds: {
          overvoltage_v: overvoltage,
          undervoltage_v: undervoltage,
          overcurrent_a: overcurrent,
          idle_current_threshold_a: idleCurrent,
          overtemperature_c: overtemp,
          vibration_warning_g: vibWarn,
          vibration_critical_g: vibCrit,
        },
      };
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Invalid settings values.",
      });
      return;
    }

    setIsSaving(true);
    confirmedSaveRef.current = null;
    try {
      const ok = await store.runProtectedAction(async () => {
        const res = await retroApi.updateSettings(payload);
        confirmedSaveRef.current = res.settings;
        store.applySettingsSnapshot(res.settings);
      });
      if (ok) {
        const confirmed = confirmedSaveRef.current as AppSettings | null;
        if (confirmed) {
          const synced = toDraft(confirmed);
          hydratedDeviceRef.current = confirmed.device_id;
          setBaselineDraft(synced);
          setDraft(synced);
        }
        setFeedback({
          tone: "success",
          text: `Settings and thresholds saved to database for ${store.deviceId}.`,
        });
      }
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to save settings.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-900">Settings &amp; Configuration</h2>
          <p className="text-xs text-slate-500">
            Configure device-isolated thresholds, tariff, refresh interval, reduced-motion accessibility, and API endpoint.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ${
              store.operatingMode === "hardware"
                ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                : "bg-violet-50 text-violet-800 ring-violet-200"
            }`}
          >
            {store.operatingMode === "hardware" ? "Hardware Mode" : "Demo Mode"} • {store.deviceId}
          </span>
          {hasUnsavedChanges ? (
            <span
              data-testid="unsaved-settings-badge"
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
            >
              <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
              Unsaved changes ({dirtyCount} {dirtyCount === 1 ? "field" : "fields"})
            </span>
          ) : (
            serverSettings && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Synced with server
              </span>
            )
          )}
        </div>
      </div>

      {feedback && (
        <StatusBanner
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Settings Saved" : "Validation Error"}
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
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Appliance, Tariff &amp; Demonstration Thresholds
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Settings are isolated per device ({store.deviceId}). Background telemetry polling will not overwrite your unsaved edits.
            </p>
          </div>
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            Physical Relay Control: Disabled (Read-Only)
          </span>
        </div>

        {hasUnsavedChanges && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900">
            <span className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
              You have {dirtyCount} unsaved {dirtyCount === 1 ? "change" : "changes"}. Click Save Settings to persist to the database or Cancel Changes to revert.
            </span>
          </div>
        )}

        {!draft ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 9 }).map((_, idx) => (
              <div key={idx} className="h-14 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="rg-appliance-name" className="block text-xs font-semibold text-slate-700">
                  Appliance Name
                </label>
                <input
                  id="rg-appliance-name"
                  type="text"
                  value={draft.appliance_name}
                  onChange={(e) => updateField("appliance_name", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-tariff" className="block text-xs font-semibold text-slate-700">
                  Electricity Tariff (₹/kWh)
                </label>
                <input
                  id="rg-tariff"
                  type="number"
                  step="0.1"
                  value={draft.tariff_inr_per_kwh}
                  onChange={(e) => updateField("tariff_inr_per_kwh", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-timezone" className="block text-xs font-semibold text-slate-700">
                  Display Timezone
                </label>
                <input
                  id="rg-timezone"
                  type="text"
                  value={draft.timezone}
                  onChange={(e) => updateField("timezone", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="rg-overvoltage" className="block text-xs font-semibold text-slate-700">
                  Overvoltage Threshold (V)
                </label>
                <input
                  id="rg-overvoltage"
                  type="number"
                  step="0.1"
                  value={draft.overvoltage_v}
                  onChange={(e) => updateField("overvoltage_v", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-undervoltage" className="block text-xs font-semibold text-slate-700">
                  Undervoltage Threshold (V)
                </label>
                <input
                  id="rg-undervoltage"
                  type="number"
                  step="0.1"
                  value={draft.undervoltage_v}
                  onChange={(e) => updateField("undervoltage_v", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-overcurrent" className="block text-xs font-semibold text-slate-700">
                  Overcurrent Threshold (A)
                </label>
                <input
                  id="rg-overcurrent"
                  type="number"
                  step="0.01"
                  value={draft.overcurrent_a}
                  onChange={(e) => updateField("overcurrent_a", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="rg-idle-current" className="block text-xs font-semibold text-slate-700">
                  Idle Current Cutoff (A)
                </label>
                <input
                  id="rg-idle-current"
                  type="number"
                  step="0.001"
                  min="0"
                  max="10"
                  value={draft.idle_current_threshold_a}
                  onChange={(e) => updateField("idle_current_threshold_a", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-overtemp" className="block text-xs font-semibold text-slate-700">
                  Overheating Threshold (°C)
                </label>
                <input
                  id="rg-overtemp"
                  type="number"
                  step="0.5"
                  value={draft.overtemperature_c}
                  onChange={(e) => updateField("overtemperature_c", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-vib-warn" className="block text-xs font-semibold text-slate-700">
                  Vibration Warning (g RMS)
                </label>
                <input
                  id="rg-vib-warn"
                  type="number"
                  step="0.01"
                  value={draft.vibration_warning_g}
                  onChange={(e) => updateField("vibration_warning_g", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="rg-vib-crit" className="block text-xs font-semibold text-slate-700">
                  Vibration Critical (g RMS)
                </label>
                <input
                  id="rg-vib-crit"
                  type="number"
                  step="0.01"
                  value={draft.vibration_critical_g}
                  onChange={(e) => updateField("vibration_critical_g", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-offline-timeout" className="block text-xs font-semibold text-slate-700">
                  Offline Timeout (seconds)
                </label>
                <input
                  id="rg-offline-timeout"
                  type="number"
                  min="5"
                  max="600"
                  value={draft.offline_timeout_seconds}
                  onChange={(e) => updateField("offline_timeout_seconds", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rg-refresh-ms" className="block text-xs font-semibold text-slate-700">
                  Refresh Interval (ms)
                </label>
                <input
                  id="rg-refresh-ms"
                  type="number"
                  min="500"
                  max="60000"
                  step="500"
                  value={draft.data_refresh_interval_ms}
                  onChange={(e) => updateField("data_refresh_interval_ms", e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Toggles */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  { key: "notifications_enabled", label: "Alert Notifications Enabled" },
                  { key: "reduced_motion", label: "Reduced Motion Accessibility" },
                  { key: "demo_mode", label: "Demo Mode Indicators" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs font-semibold text-slate-700"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={draft[item.key]}
                    onChange={(e) => updateField(item.key, e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
              ))}
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              Version {serverSettings?.application_version || "1.0.0"} •{" "}
              {serverSettings?.institution || "NIE Mysuru"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCancelChanges}
              disabled={!hasUnsavedChanges || isSaving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Cancel Changes
            </button>
            <button
              type="submit"
              disabled={!draft || isSaving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
