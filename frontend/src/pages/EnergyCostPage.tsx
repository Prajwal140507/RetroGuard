import { useState, type FormEvent } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Calculator, Calendar, Clock, IndianRupee, Info, Zap } from "lucide-react";
import { AnimatedNumber } from "../animations/AnimatedNumber";
import { EmptyStateCard, StatusBanner } from "../components/UiStates";
import type { RetroGuardStore } from "../hooks/useRetroGuardData";
import { retroApi } from "../services/api";
import type { EnergySummary } from "../types/retroguard";

export function EnergyCostPage({ store }: { store: RetroGuardStore }) {
  const [customRangeEnergy, setCustomRangeEnergy] = useState<EnergySummary | null>(null);
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [tariffInput, setTariffInput] = useState<string>(
    String(store.energy?.tariff_inr_per_kwh ?? store.settings?.tariff_inr_per_kwh ?? 7.5)
  );
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const energy = customRangeEnergy ?? store.energy;
  const reducedMotion = store.settings?.reduced_motion ?? false;

  const handleTariffSave = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsed = Number(tariffInput);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) {
      setFeedback({ tone: "error", text: "Enter a valid tariff between 0.01 and 100 ₹/kWh." });
      return;
    }
    try {
      const ran = await store.runProtectedAction(async () => {
        await retroApi.updateSettings({ device_id: store.deviceId, tariff_inr_per_kwh: parsed });
      });
      if (ran) {
        setFeedback({ tone: "success", text: `Electricity tariff updated to ₹${parsed.toFixed(2)}/kWh.` });
      }
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof Error ? err.message : "Failed to update tariff." });
    }
  };

  const applyCustomDates = async () => {
    if (!startInput && !endInput) {
      setCustomRangeEnergy(null);
      return;
    }
    try {
      const res = await retroApi.getDeviceEnergy(
        store.deviceId,
        store.sourceFilter,
        startInput ? new Date(startInput).toISOString() : undefined,
        endInput ? new Date(endInput).toISOString() : undefined
      );
      setCustomRangeEnergy(res);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof Error ? err.message : "Invalid date range." });
    }
  };

  if (!energy) {
    return (
      <EmptyStateCard
        title="Energy Analytics Unavailable"
        description="Connect to the RetroGuard backend to view integrated power and INR cost metrics."
      />
    );
  }

  const comparisonData = [
    { period: "Yesterday", wh: energy.yesterday?.energy_wh ?? 0, cost: energy.yesterday?.cost_inr ?? 0 },
    { period: "Today", wh: energy.today.energy_wh, cost: energy.today.cost_inr },
    { period: "7 Days", wh: energy.weekly.energy_wh, cost: energy.weekly.cost_inr },
    { period: "30 Days", wh: energy.monthly.energy_wh, cost: energy.monthly.cost_inr },
    { period: "All Time", wh: energy.total.energy_wh, cost: energy.total.cost_inr },
  ];

  const pStats = energy.power_stats;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-900">Energy &amp; Electricity Cost (₹)</h2>
          <p className="text-xs text-slate-500">
            Timestamp-integrated energy from actual sample intervals (P = V × I, Cost = kWh × ₹/kWh).
          </p>
        </div>

        <form onSubmit={handleTariffSave} className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-1.5 shadow-2xs">
          <IndianRupee className="h-4 w-4 text-amber-600" />
          <label className="text-xs font-semibold text-slate-600">Tariff (₹/kWh):</label>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="100"
            value={tariffInput}
            onChange={(e) => setTariffInput(e.target.value)}
            className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500"
          />
          <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700">
            Update
          </button>
        </form>
      </div>

      {feedback && (
        <StatusBanner
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Updated" : "Error"}
          message={feedback.text}
        />
      )}

      {/* Key Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rg-card rg-surface-sky p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>INSTANTANEOUS POWER</span>
            <Zap className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            <AnimatedNumber value={energy.instantaneous_power_w} decimals={2} suffix=" W" reducedMotion={reducedMotion} />
          </p>
          <p className="mt-1 font-mono-num text-[11px] text-slate-500">
            Min {pStats?.min_power_w ?? "--"} W • Avg {pStats?.avg_power_w ?? "--"} W • Max {pStats?.max_power_w ?? "--"} W
          </p>
        </div>

        <div className="rg-card rg-surface-mint p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>ACTUAL ACCUMULATED</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">MEASURED</span>
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            <AnimatedNumber value={energy.total.energy_wh} decimals={4} suffix=" Wh" reducedMotion={reducedMotion} />
          </p>
          <p className="mt-1 font-mono-num text-xs text-slate-500">
            {energy.total.energy_kwh.toFixed(6)} kWh • Today: {energy.today.energy_wh.toFixed(4)} Wh
          </p>
        </div>

        <div className="rg-card rg-surface-champagne p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>OPERATING DURATION</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            <AnimatedNumber value={pStats?.operating_duration_seconds ?? 0} decimals={1} suffix=" s" reducedMotion={reducedMotion} />
          </p>
          <p className="mt-1 font-mono-num text-xs text-slate-500">
            Total Cost: ₹{energy.total.cost_inr.toFixed(4)} • Yesterday: {energy.yesterday?.energy_wh.toFixed(4) ?? "0.0000"} Wh
          </p>
        </div>

        <div className="rg-card rg-surface-lavender p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>PROJECTED MONTHLY (EST.)</span>
            <Calculator className="h-4 w-4 text-violet-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {energy.projection.available && energy.projection.estimated_monthly_cost_inr !== null ? (
              <AnimatedNumber
                value={energy.projection.estimated_monthly_cost_inr}
                decimals={2}
                prefix="₹"
                reducedMotion={reducedMotion}
              />
            ) : (
              <span className="text-base font-semibold text-slate-400">Insufficient data</span>
            )}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {energy.projection.available
              ? `~${energy.projection.estimated_monthly_kwh} kWh/mo (ESTIMATED)`
              : "Needs ≥10s valid monitored intervals"}
          </p>
        </div>
      </div>

      {/* Custom Date Range Energy Query */}
      <section className="rg-card flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2 self-center text-xs font-bold text-slate-700">
            <Calendar className="h-4 w-4 text-blue-600" />
            Custom Date-Range Energy:
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-500">Start</label>
            <input
              type="datetime-local"
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-500">End</label>
            <input
              type="datetime-local"
              value={endInput}
              onChange={(e) => setEndInput(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={applyCustomDates}
            className="rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Calculate Range
          </button>
          {customRangeEnergy && (
            <button
              type="button"
              onClick={() => {
                setStartInput("");
                setEndInput("");
                setCustomRangeEnergy(null);
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"
            >
              Reset
            </button>
          )}
        </div>

        {energy.custom_range && (
          <div className="rounded-xl bg-blue-50 px-3 py-1.5 font-mono-num text-xs font-semibold text-blue-900">
            Custom Range: {energy.custom_range.energy_wh.toFixed(4)} Wh (₹{energy.custom_range.cost_inr.toFixed(4)})
          </div>
        )}
      </section>

      {/* Period Breakdown + Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rg-card p-4">
          <h3 className="font-display text-sm font-bold text-slate-900">Hourly Energy History (Wh)</h3>
          <p className="mb-3 text-xs text-slate-500">Accumulated across valid consecutive sample intervals</p>
          <div className="h-60 w-full">
            {energy.hourly_series.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400">
                No integrated hourly buckets yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={energy.hourly_series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748B" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748B" }} width={46} />
                  <Tooltip />
                  <Bar dataKey="energy_wh" name="Energy (Wh)" fill="#10B981" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rg-card p-4">
          <h3 className="font-display text-sm font-bold text-slate-900">Yesterday vs Today vs Weekly vs Monthly</h3>
          <p className="mb-3 text-xs text-slate-500">Low-wattage DC motor consumption precision (Wh)</p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#64748B" }} />
                <YAxis tick={{ fontSize: 11, fill: "#64748B" }} width={46} />
                <Tooltip />
                <Bar dataKey="wh" name="Energy (Wh)" fill="#3B82F6" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Gap Protection & Estimation Disclosure */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/75 px-4 py-3 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div>
          <p className="font-semibold">Actual vs Estimated Energy &amp; Gap Protection</p>
          <p className="mt-0.5">
            {energy.projection.basis} Unexplained offline/data gaps skipped without inflating energy:{" "}
            <strong className="font-mono-num">{energy.skipped_gap_intervals}</strong> interval(s).
          </p>
        </div>
      </div>
    </div>
  );
}
