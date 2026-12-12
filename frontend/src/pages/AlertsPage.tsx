import { useState } from "react";
import { motion } from "motion/react";
import { AlertOctagon, AlertTriangle, BellRing, Check, CheckCircle2, Info } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyStateCard, StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { retroApi } from "../services/api";
import { formatTimestamp } from "../utils/formatters";

export function AlertsPage({ store }: { store: RetroGuardStore }) {
  const [filter, setFilter] = useState<"all" | "active" | "resolved">("all");
  const [ackError, setAckError] = useState<string | null>(null);
  const [permStatus, setPermStatus] = useState<string | null>(null);
  const tz = store.settings?.timezone ?? "Asia/Kolkata";

  const visible = store.alerts.filter((a) => (filter === "all" ? true : a.status === filter));
  const freqData = store.alertFrequency?.by_type ?? [];

  const handleAck = async (alertId: number) => {
    setAckError(null);
    try {
      await store.runProtectedAction(async () => {
        await retroApi.acknowledgeAlert(alertId);
      });
    } catch (err) {
      setAckError(err instanceof Error ? err.message : "Failed to acknowledge alert.");
    }
  };

  const handleEnableBrowserAlerts = async () => {
    const res = await store.requestBrowserNotifications();
    setPermStatus(res);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-900">Alerts &amp; Notification Centre</h2>
          <p className="text-xs text-slate-500">
            Deduplicated threshold, AI-detected unusual behaviour, sensor quality, offline, and recovery alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleEnableBrowserAlerts}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
          >
            <BellRing className="h-3.5 w-3.5" />
            {store.browserAlertsEnabled ? "Browser Alerts Enabled (Tab Open)" : "Enable Browser Alerts"}
          </button>

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
            {(["all", "active", "resolved"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                  filter === tab ? "bg-emerald-600 text-white" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {permStatus && (
        <StatusBanner
          tone={permStatus === "granted" ? "success" : "warning"}
          title="Browser Notification Permission"
          message={
            permStatus === "granted"
              ? "Browser notifications enabled while this RetroGuard tab remains open."
              : `Notification permission status: ${permStatus}. Alerts remain visible inside this page.`
          }
        />
      )}

      {ackError && <StatusBanner tone="error" title="Acknowledge Failed" message={ackError} />}

      {/* Alert Frequency Analysis */}
      {freqData.length > 0 && (
        <section className="rg-card p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-slate-900">Alert Frequency Analysis (Occurrences)</h3>
            <div className="flex gap-2 text-[11px] font-semibold">
              <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-red-700">
                Critical: {store.alertFrequency?.by_severity?.critical ?? 0}
              </span>
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800">
                Warning: {store.alertFrequency?.by_severity?.warning ?? 0}
              </span>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-blue-700">
                Info: {store.alertFrequency?.by_severity?.info ?? 0}
              </span>
            </div>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={freqData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="alert_type" tick={{ fontSize: 10, fill: "#64748B" }} />
                <YAxis tick={{ fontSize: 10, fill: "#64748B" }} width={32} />
                <Tooltip />
                <Bar dataKey="total_occurrences" name="Total Occurrences" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {visible.length === 0 ? (
        <EmptyStateCard
          title="No Alerts in This View"
          description="Deduplicated alerts will appear here whenever a threshold breach, AI anomaly, sensor failure, or offline timeout occurs."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((alert) => {
            const isCrit = alert.severity === "critical";
            const isWarn = alert.severity === "warning";
            const Icon = isCrit ? AlertOctagon : isWarn ? AlertTriangle : Info;

            return (
              <motion.div
                key={alert.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={`rg-card border-l-4 p-4 ${
                  alert.status === "resolved"
                    ? "border-l-emerald-400 opacity-90"
                    : isCrit
                      ? "border-l-red-500"
                      : isWarn
                        ? "border-l-amber-500"
                        : "border-l-blue-500"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        isCrit
                          ? "bg-red-50 text-red-600"
                          : isWarn
                            ? "bg-amber-50 text-amber-600"
                            : "bg-blue-50 text-blue-600"
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-slate-900">{alert.title}</h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isCrit
                              ? "bg-red-100 text-red-700"
                              : isWarn
                                ? "bg-amber-100 text-amber-800"
                                : "bg-blue-100 text-blue-700"
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                          {alert.is_demo ? "DEMO DATA" : "REAL DATA"}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          Deduplicated ×{alert.occurrence_count}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            alert.status === "active"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {alert.status === "resolved" ? "Recovered / Resolved" : "Active"}
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-slate-700">{alert.description}</p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span>Device: {alert.device_id}</span>
                        <span>Last triggered: {formatTimestamp(alert.last_triggered_at, tz)}</span>
                        {alert.resolved_at && (
                          <span className="text-emerald-700">Recovered: {formatTimestamp(alert.resolved_at, tz)}</span>
                        )}
                        {alert.recorded_value !== null && (
                          <span className="font-mono-num">
                            Reading: {alert.recorded_value} {alert.unit || ""}
                          </span>
                        )}
                        {alert.threshold_value !== null && (
                          <span className="font-mono-num">
                            Threshold: {alert.threshold_value} {alert.unit || ""}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    {alert.acknowledged ? (
                      <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledged
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAck(alert.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 active:scale-95"
                      >
                        <Check className="h-3.5 w-3.5" /> Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
