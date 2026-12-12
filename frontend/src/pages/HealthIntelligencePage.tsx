import { useState } from "react";
import { motion } from "motion/react";
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HealthGauge } from "../animations/HealthGauge";
import { EmptyStateCard, StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { retroApi } from "../services/api";
import { formatShortTime, formatTimestamp } from "../utils/formatters";

export function HealthIntelligencePage({ store }: { store: RetroGuardStore }) {
  const health = store.healthAnalysis;
  const ai = store.aiInsights;
  const tz = store.settings?.timezone ?? "Asia/Kolkata";
  const reducedMotion = store.settings?.reduced_motion ?? false;
  const [retraining, setRetraining] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (!health) {
    return (
      <EmptyStateCard
        title="Health Intelligence Pending"
        description="Waiting for backend health evaluation data."
      />
    );
  }

  const validPct = Math.round((health.metrics.valid_ratio ?? 0) * 100);
  const trends = health.metrics.trends || {};
  const healthTrendData = (health.health_history || []).map((pt) => ({
    time: formatShortTime(pt.evaluated_at, tz),
    score: pt.health_score,
  }));

  const aiHistoryData = (ai?.recent_history || []).map((pt) => ({
    time: formatShortTime(pt.evaluated_at, tz),
    score: pt.anomaly_score,
  }));

  const latestAi = ai?.latest_inference;
  const modelMeta = ai?.model_metadata;

  const handleRetrain = async () => {
    setAiNotice(null);
    setRetraining(true);
    try {
      const ok = await store.runProtectedAction(async () => {
        await retroApi.retrainAiModel();
      });
      if (ok) {
        setAiNotice({ tone: "success", text: "Isolation Forest model retrained and evaluated on simulated split." });
      }
    } catch (err) {
      setAiNotice({ tone: "error", text: err instanceof Error ? err.message : "Failed to retrain AI model." });
    } finally {
      setRetraining(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-extrabold text-slate-900">
          Appliance Health, Advisories &amp; AI Insights
        </h2>
        <p className="text-xs text-slate-500">
          Conventional threshold &amp; stability scoring plus an independent experimental Isolation Forest module.
        </p>
      </div>

      {/* Health Score + Explainable Factors */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rg-card rg-surface-lavender flex flex-col items-center justify-center p-6 lg:col-span-4">
          <HealthGauge
            score={health.health_score}
            status={health.health_status}
            size={172}
            reducedMotion={reducedMotion}
          />
          <p className="mt-2 text-xs font-bold text-slate-800">{health.health_label || health.health_status}</p>
          <p className="mt-1 text-center text-[11px] text-slate-500">
            Evaluated at {formatTimestamp(health.evaluated_at, tz)}
          </p>

          <div className="mt-4 w-full space-y-2 rounded-2xl border border-violet-100 bg-white/85 p-3 text-xs">
            <div className="flex items-center justify-between font-semibold text-slate-700">
              <span>Sensor Data Quality</span>
              <span className="font-mono-num">{validPct}% valid</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full transition-all ${
                  validPct >= 90 ? "bg-emerald-500" : validPct >= 70 ? "bg-amber-500" : "bg-red-500"
                }`}
                style={{ width: `${validPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Voltage σ: {health.metrics.voltage_stability?.std_dev_v ?? "--"} V</span>
              <span>
                Run Duty: {Math.round((health.metrics.operating_pattern?.running_ratio ?? 0) * 100)}%
              </span>
            </div>
          </div>
        </section>

        <div className="space-y-4 lg:col-span-8">
          {/* Individual Score Factors */}
          <section className="rg-card p-5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-violet-600" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Score Contribution Breakdown (from 100)
              </h3>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(health.score_factors || []).map((f) => (
                <div
                  key={f.factor}
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{f.factor}</p>
                    <p className="text-[11px] text-slate-500">{f.detail}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono-num text-[11px] font-bold ${
                      f.deduction > 0 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {f.deduction > 0 ? `-${f.deduction}` : "0"}
                  </span>
                </div>
              ))}
            </div>

            {health.metrics.persistent_abnormalities.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {health.metrics.persistent_abnormalities.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700"
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Intelligent Maintenance Advisories */}
          <section className="rg-card rg-surface-mint p-5">
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-emerald-600" />
              <h3 className="font-display text-sm font-bold text-slate-900">Intelligent Maintenance Advisories</h3>
            </div>
            <div className="mt-3 space-y-2.5">
              {(health.advisories || []).map((adv, idx) => (
                <motion.div
                  key={`${adv.title}-${idx}`}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="rounded-xl border border-emerald-100 bg-white/90 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{adv.title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        adv.severity === "critical"
                          ? "bg-red-100 text-red-700"
                          : adv.severity === "warning"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      {adv.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{adv.recommendation}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    <strong>Reason:</strong> {adv.reason} • <strong>Window:</strong> {adv.observation_period} •{" "}
                    <strong>Evidence:</strong> {adv.supporting_readings}
                  </p>
                </motion.div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Trend Analysis + Health Score Trend Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-6">
          {[
            { key: "temperature" as const, title: "Temperature Trend", data: trends.temperature },
            { key: "current" as const, title: "Current Trend", data: trends.current },
            { key: "vibration" as const, title: "Vibration Trend", data: trends.vibration },
          ].map(({ key, title, data }) => {
            const slope = data?.slope_per_min;
            const isRising = data?.status === "rising";
            return (
              <div key={key} className="rg-card p-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-xs font-bold text-slate-900">{title}</h4>
                  {isRising ? (
                    <TrendingUp className="h-4 w-4 text-amber-500" />
                  ) : (
                    <TrendingDown className="h-4 w-4 text-emerald-600" />
                  )}
                </div>
                <p className="mt-2 text-base font-bold capitalize text-slate-900">
                  {(data?.status || "insufficient_data").replace("_", " ")}
                </p>
                <p className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                  {slope !== null && slope !== undefined ? `${slope >= 0 ? "+" : ""}${slope} ${data?.unit}` : "Insufficient"}
                </p>
              </div>
            );
          })}
        </div>

        <div className="rg-card p-4 lg:col-span-6">
          <h3 className="font-display text-sm font-bold text-slate-900">Health Score Trend</h3>
          <div className="mt-2 h-36 w-full">
            {healthTrendData.length < 2 ? (
              <div className="flex h-full items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400">
                Waiting for multiple health snapshots...
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={healthTrendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#64748B" }} width={32} />
                  <Tooltip />
                  <Area type="monotone" dataKey="score" stroke="#8B5CF6" fill="#EDE9FE" strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Experimental AI Insights Section */}
      <section className="rg-card rg-surface-sky p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <motion.div
              animate={modelMeta?.available && !reducedMotion ? { scale: [1, 1.08, 1] } : undefined}
              transition={{ duration: 2.2, repeat: Infinity }}
              className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-xs"
            >
              <BrainCircuit className="h-5 w-5" />
            </motion.div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-extrabold text-slate-900">
                  AI Insights — Experimental Anomaly Detection
                </h3>
                <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[10px] font-bold text-violet-700">
                  TRAINED ON SIMULATED DATA
                </span>
              </div>
              <p className="text-xs text-slate-500">
                scikit-learn Isolation Forest kept independent from conventional threshold monitoring.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRetrain}
            disabled={retraining}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 shadow-2xs hover:bg-blue-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retraining ? "animate-spin" : ""}`} />
            {retraining ? "Retraining..." : "Retrain on Simulated Split"}
          </button>
        </div>

        {store.operatingMode === "hardware" && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950">
            <strong>Hardware Mode AI Notice:</strong> The experimental Isolation Forest model was trained solely on
            simulated DC motor data. Real-world predictive maintenance accuracy will only be evaluated after physical
            UNO R4 WiFi baseline logs are collected and validated under Phase 9B/9C.
          </div>
        )}

        {aiNotice && (
          <div className="mt-3">
            <StatusBanner tone={aiNotice.tone} title="AI Model Status" message={aiNotice.text} />
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-2xl border border-blue-100 bg-white/90 p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase">AI Monitoring Status</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  !modelMeta?.available
                    ? "bg-slate-100 text-slate-600"
                    : latestAi?.is_anomaly
                      ? "bg-red-100 text-red-700"
                      : "bg-emerald-100 text-emerald-700"
                }`}
              >
                {!modelMeta?.available
                  ? "Model Unavailable (Fallback Active)"
                  : latestAi?.behavior_label || "Ready"}
              </span>
            </div>

            <div className="flex items-baseline justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Anomaly Score (0–100)</p>
                <p className="font-mono-num text-3xl font-extrabold text-slate-900">
                  {latestAi?.anomaly_score !== null && latestAi?.anomaly_score !== undefined
                    ? latestAi.anomaly_score
                    : "--"}
                </p>
              </div>
              <div className="text-right text-[11px] text-slate-500">
                <p>Model: {modelMeta?.model_version || "unavailable"}</p>
                <p>Recent anomalies: {ai?.recent_anomaly_count ?? 0}</p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-600">
              {latestAi?.explanation || "Stream valid telemetry samples to observe live Isolation Forest inference."}
            </p>

            {/* Contributing Sensor Deviations */}
            {(latestAi?.contributing_deviations || []).length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-bold text-slate-700 uppercase">Contributing Sensor Deviations</p>
                {latestAi!.contributing_deviations.map((d) => (
                  <div key={d.feature} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
                    <span className="font-semibold text-slate-700">
                      {d.label}: {d.value} {d.unit} (baseline ~{d.baseline_mean})
                    </span>
                    <span className="font-mono-num font-bold text-blue-700">z={d.z_score >= 0 ? `+${d.z_score}` : d.z_score}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-blue-100 bg-white/90 p-4 lg:col-span-7">
            <div>
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-bold text-slate-900">AI Anomaly Score History</h4>
                <Activity className="h-4 w-4 text-blue-600" />
              </div>
              <div className="mt-2 h-44 w-full">
                {aiHistoryData.length < 2 ? (
                  <div className="flex h-full items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400">
                    Waiting for AI anomaly history...
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={aiHistoryData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#64748B" }} width={32} />
                      <Tooltip />
                      <Area type="monotone" dataKey="score" stroke="#3B82F6" fill="#DBEAFE" strokeWidth={2} isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {modelMeta?.evaluation_metrics && (
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center font-mono-num text-[11px]">
                <div>
                  <p className="text-[10px] text-slate-400">Sim. Precision</p>
                  <p className="font-bold text-slate-800">{(modelMeta.evaluation_metrics.precision * 100).toFixed(1)}%</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-400">Sim. Recall</p>
                  <p className="font-bold text-slate-800">{(modelMeta.evaluation_metrics.recall * 100).toFixed(1)}%</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-400">Sim. F1</p>
                  <p className="font-bold text-slate-800">{(modelMeta.evaluation_metrics.f1_score * 100).toFixed(1)}%</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Honest Scope Disclaimers */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <p>
          <strong>Analytical Scope:</strong> {health.score_disclaimer}{" "}
          {modelMeta?.training_summary?.disclaimer ||
            "Simulated evaluation metrics do not represent real-world appliance fault detection accuracy."}
        </p>
      </div>
    </div>
  );
}
