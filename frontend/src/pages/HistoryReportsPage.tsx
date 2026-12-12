import { useState } from "react";
import { Download, FileDown, FileText, Printer } from "lucide-react";
import { EmptyStateCard, StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { getStoredOperatorSession, retroApi } from "../services/api";
import type { HistoryResponse } from "../types/retroguard";
import { formatTimestamp } from "../utils/formatters";

const PAGE_SIZE = 40;

export function HistoryReportsPage({ store }: { store: RetroGuardStore }) {
  const [tab, setTab] = useState<"readings" | "alerts" | "status" | "ai">("readings");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [pagedHistory, setPagedHistory] = useState<HistoryResponse | null>(null);
  const [offset, setOffset] = useState(0);
  const [filtering, setFiltering] = useState(false);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const activeHistory = pagedHistory ?? store.history;
  const rows = activeHistory?.readings ?? [];

  const loadPage = async (nextOffset: number) => {
    setFiltering(true);
    try {
      const res = await retroApi.getHistory(store.deviceId, {
        range: customStart || customEnd ? "custom" : store.historyRange,
        start: customStart ? new Date(customStart).toISOString() : undefined,
        end: customEnd ? new Date(customEnd).toISOString() : undefined,
        source: store.sourceFilter,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setPagedHistory(res);
      setOffset(nextOffset);
    } finally {
      setFiltering(false);
    }
  };

  const handleDownloadReport = async (format: "pdf" | "csv") => {
    setDownloadNotice(null);
    setPdfDownloading(true);
    try {
      const url =
        format === "pdf"
          ? retroApi.getPdfReportUrl(store.deviceId, {
              source: store.sourceFilter,
              range: customStart || customEnd ? "custom" : "daily",
              start: customStart ? new Date(customStart).toISOString() : undefined,
              end: customEnd ? new Date(customEnd).toISOString() : undefined,
            })
          : retroApi.getCsvExportUrl(store.deviceId, exportOpts);

      const { token } = getStoredOperatorSession();
      const resp = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!resp.ok) {
        throw new Error(`${format.toUpperCase()} export failed with HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download =
        format === "pdf"
          ? `${store.deviceId}-retroguard-report.pdf`
          : `${store.deviceId}-telemetry-report.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
      setDownloadNotice({
        tone: "success",
        text: `Downloaded ${format.toUpperCase()} report (${Math.max(1, Math.round(blob.size / 1024))} KB).`,
      });
    } catch (err) {
      setDownloadNotice({
        tone: "error",
        text: err instanceof Error ? err.message : `${format.toUpperCase()} download failed.`,
      });
    } finally {
      setPdfDownloading(false);
    }
  };

  const exportOpts = {
    source: store.sourceFilter,
    range: customStart || customEnd ? "custom" : "all",
    start: customStart ? new Date(customStart).toISOString() : undefined,
    end: customEnd ? new Date(customEnd).toISOString() : undefined,
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-900">Historical Data &amp; Reports</h2>
          <p className="text-xs text-slate-500">
            Paginated database logs, AI anomaly history, downloadable PDF &amp; CSV reports, and print view.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleDownloadReport("pdf")}
            disabled={pdfDownloading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 disabled:opacity-60"
          >
            <FileDown className="h-3.5 w-3.5" />
            {pdfDownloading ? "Generating..." : "Download PDF Report"}
          </button>
          <button
            type="button"
            onClick={() => handleDownloadReport("csv")}
            disabled={pdfDownloading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      </div>

      {downloadNotice && (
        <StatusBanner
          tone={downloadNotice.tone}
          title={downloadNotice.tone === "success" ? "Report Ready" : "Report Error"}
          message={downloadNotice.text}
        />
      )}

      {/* Filters & Tabs */}
      <div className="no-print rg-card flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Data Source</label>
            <select
              value={store.sourceFilter}
              onChange={(e) => {
                setPagedHistory(null);
                store.setSourceFilter(e.target.value as "all" | "simulator" | "hardware");
              }}
              className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="all">All Sources</option>
              <option value="simulator">Simulator Only (Demo)</option>
              <option value="hardware">Hardware Only</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">From (Local)</label>
            <input
              type="datetime-local"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">To (Local)</label>
            <input
              type="datetime-local"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
            />
          </div>
          <button
            type="button"
            onClick={() => loadPage(0)}
            disabled={filtering}
            className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            {filtering ? "Loading..." : "Apply / Paginate"}
          </button>
          {pagedHistory !== null && (
            <button
              type="button"
              onClick={() => {
                setCustomStart("");
                setCustomEnd("");
                setPagedHistory(null);
                setOffset(0);
              }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600"
            >
              Reset
            </button>
          )}
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-1">
          {(
            [
              { id: "readings", label: "Sensor & Power" },
              { id: "ai", label: "AI Anomaly History" },
              { id: "alerts", label: "Alert History" },
              { id: "status", label: "Operating History" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.id ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Report Header Summary */}
      <div className="rg-card rg-surface-sky flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
        <div className="flex items-center gap-2.5">
          <FileText className="h-5 w-5 text-blue-600" />
          <div>
            <p className="font-bold text-slate-900">
              {store.settings?.appliance_name || "DC Motor Demo Unit"} ({store.deviceId})
            </p>
            <p className="text-slate-500">
              Source: {store.sourceFilter.toUpperCase()} • Timezone: {tz} • NIE Mysuru
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-5 font-mono-num">
          <div>
            <span className="text-slate-400">Records: </span>
            <strong>{activeHistory?.total_count ?? rows.length}</strong>
          </div>
          <div>
            <span className="text-slate-400">Energy: </span>
            <strong>{(store.energy?.total.energy_wh ?? 0).toFixed(4)} Wh</strong>
          </div>
          <div>
            <span className="text-slate-400">Cost: </span>
            <strong>₹{(store.energy?.total.cost_inr ?? 0).toFixed(4)}</strong>
          </div>
        </div>
      </div>

      {tab === "readings" && (
        <div className="rg-card overflow-hidden p-4">
          {rows.length === 0 ? (
            <EmptyStateCard title="No Sensor Records Found" description="Adjust filters or stream telemetry samples." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 pr-3">Timestamp</th>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 pr-3">Voltage (V)</th>
                      <th className="py-2 pr-3">Current (A)</th>
                      <th className="py-2 pr-3">Temp (°C)</th>
                      <th className="py-2 pr-3">Vib (g)</th>
                      <th className="py-2 pr-3">Power (W)</th>
                      <th className="py-2 pr-3">Relay</th>
                      <th className="py-2">Quality</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-num">
                    {[...rows].reverse().map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 pr-3 font-sans text-slate-600">{formatTimestamp(r.timestamp, tz)}</td>
                        <td className="py-2 pr-3 font-sans">
                          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                            {r.is_demo ? "DEMO" : "HW"}
                          </span>
                        </td>
                        <td className="py-2 pr-3">{r.voltage ?? "--"}</td>
                        <td className="py-2 pr-3">{r.current ?? "--"}</td>
                        <td className="py-2 pr-3">{r.temperature ?? "--"}</td>
                        <td className="py-2 pr-3">{r.vibration ?? "--"}</td>
                        <td className="py-2 pr-3">{r.power_w ?? "--"}</td>
                        <td className="py-2 pr-3 font-sans font-semibold">{r.relay_status}</td>
                        <td className="py-2 font-sans">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              r.data_quality === "valid"
                                ? "bg-emerald-50 text-emerald-700"
                                : r.data_quality === "partial"
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-red-50 text-red-700"
                            }`}
                          >
                            {r.data_quality}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagedHistory && (
                <div className="no-print mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <span className="text-slate-500">
                    Showing {offset + 1}–{offset + rows.length} of {pagedHistory.total_count}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={offset === 0 || filtering}
                      onClick={() => loadPage(Math.max(0, offset - PAGE_SIZE))}
                      className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-700 disabled:opacity-40"
                    >
                      Newer
                    </button>
                    <button
                      type="button"
                      disabled={!pagedHistory.has_more || filtering}
                      onClick={() => loadPage(offset + PAGE_SIZE)}
                      className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-700 disabled:opacity-40"
                    >
                      Older
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "ai" && (
        <div className="rg-card overflow-x-auto p-4">
          {(store.aiInsights?.recent_history ?? []).length === 0 ? (
            <EmptyStateCard title="No AI Evaluations Yet" description="Valid telemetry frames will populate AI history." />
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">Evaluated At</th>
                  <th className="py-2 pr-3">Behaviour</th>
                  <th className="py-2 pr-3">Anomaly Score</th>
                  <th className="py-2 pr-3">Model</th>
                  <th className="py-2">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...(store.aiInsights?.recent_history ?? [])].reverse().map((item, idx) => (
                  <tr key={item.id ?? idx}>
                    <td className="py-2 pr-3 text-slate-500">{formatTimestamp(item.evaluated_at, tz)}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          item.is_anomaly ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {item.behavior_label}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono-num">{item.anomaly_score ?? "--"}/100</td>
                    <td className="py-2 pr-3 font-mono-num text-[11px] text-slate-500">{item.model_version}</td>
                    <td className="py-2 text-slate-600">{item.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "alerts" && (
        <div className="rg-card overflow-x-auto p-4">
          {store.alerts.length === 0 ? (
            <EmptyStateCard title="No Alert History" description="No alerts have been triggered for this device." />
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">Last Triggered</th>
                  <th className="py-2 pr-3">Alert</th>
                  <th className="py-2 pr-3">Severity</th>
                  <th className="py-2 pr-3">Count</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {store.alerts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 text-slate-500">{formatTimestamp(a.last_triggered_at, tz)}</td>
                    <td className="py-2 pr-3 font-semibold text-slate-900">{a.title}</td>
                    <td className="py-2 pr-3 uppercase font-bold">{a.severity}</td>
                    <td className="py-2 pr-3 font-mono-num">×{a.occurrence_count}</td>
                    <td className="py-2 pr-3">{a.status}</td>
                    <td className="py-2 text-slate-600">{a.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "status" && (
        <div className="rg-card overflow-x-auto p-4">
          {(store.deviceStatus?.status_history ?? []).length === 0 ? (
            <EmptyStateCard title="No Status Transitions Yet" description="Online/offline transitions appear here." />
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3">Recorded At</th>
                  <th className="py-2 pr-3">Connectivity</th>
                  <th className="py-2 pr-3">Operating</th>
                  <th className="py-2 pr-3">Relay</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(store.deviceStatus?.status_history ?? []).map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 pr-3 text-slate-500">{formatTimestamp(h.recorded_at, tz)}</td>
                    <td className="py-2 pr-3 font-semibold">{h.connectivity_status}</td>
                    <td className="py-2 pr-3">{h.operating_status}</td>
                    <td className="py-2 pr-3">{h.relay_status}</td>
                    <td className="py-2 text-slate-600">{h.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
