import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Clock, Power, Timer, WifiOff } from "lucide-react";
import type { SensorReading } from "../types/retroguard";
import { formatShortTime } from "../utils/formatters";

interface AutomaticRelayDemoCardProps {
  reading: SensorReading | null | undefined;
  isOnline: boolean;
  isStale: boolean;
  isCachedFallback: boolean;
  timezone: string;
  reducedMotion?: boolean;
}

const CYCLE_DURATION_SECONDS = 30;

export function AutomaticRelayDemoCard({
  reading,
  isOnline,
  isStale,
  isCachedFallback,
  timezone,
  reducedMotion = false,
}: AutomaticRelayDemoCardProps) {
  const rawStatus = reading?.relay_demo_status ?? null;
  const rawRemaining = reading?.relay_demo_remaining_seconds ?? null;
  const sampleKey = `${reading?.sample_id ?? "none"}:${rawStatus ?? "none"}:${rawRemaining ?? "none"}`;

  const [displaySeconds, setDisplaySeconds] = useState<number | null>(rawRemaining);

  const isLive = isOnline && !isStale && !isCachedFallback;

  useEffect(() => {
    setDisplaySeconds(rawRemaining);
    if (!isLive || rawRemaining === null || rawRemaining === undefined) {
      return;
    }

    const startedAtMs = Date.now();
    const timer = window.setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - startedAtMs) / 1000);
      setDisplaySeconds(Math.max(0, rawRemaining - elapsedSec));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [sampleKey, isLive, rawRemaining]);

  const hasDemoFields = rawStatus === "ON" || rawStatus === "OFF";
  const effectiveSeconds =
    displaySeconds !== null && displaySeconds !== undefined
      ? Math.max(0, Math.min(CYCLE_DURATION_SECONDS, displaySeconds))
      : null;
  const progressPct =
    effectiveSeconds !== null ? Math.round((effectiveSeconds / CYCLE_DURATION_SECONDS) * 100) : 0;

  const isLiveOn = isLive && rawStatus === "ON";
  const isLiveOff = isLive && rawStatus === "OFF";
  const isOfflineOrStale = hasDemoFields && !isLive;

  const surfaceClass = isLiveOn
    ? "border-emerald-200 bg-gradient-to-br from-emerald-50/85 via-white to-teal-50/60"
    : isLiveOff
      ? "border-red-200 bg-gradient-to-br from-red-50/75 via-white to-rose-50/60"
      : "border-slate-200 bg-white";

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0.01 : 0.3 }}
      aria-label="Automatic Relay Demo Status"
      className={`rg-card border p-4 transition-colors ${surfaceClass}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${
              isLiveOn
                ? "bg-emerald-500 text-white ring-emerald-300"
                : isLiveOff
                  ? "bg-red-500 text-white ring-red-300"
                  : "bg-slate-100 text-slate-500 ring-slate-200"
            }`}
          >
            {isOfflineOrStale ? <WifiOff className="h-5 w-5" /> : <Power className="h-5 w-5" />}
            {isLive && hasDemoFields && !reducedMotion && (
              <span
                aria-hidden="true"
                className={`absolute -top-1 -right-1 flex h-3 w-3`}
              >
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                    isLiveOn ? "bg-emerald-400" : "bg-red-400"
                  }`}
                />
                <span
                  className={`relative inline-flex h-3 w-3 rounded-full border border-white ${
                    isLiveOn ? "bg-emerald-600" : "bg-red-600"
                  }`}
                />
              </span>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Automatic Relay Demo (30s ON / 30s OFF)
              </h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-slate-600 uppercase">
                Simulated Firmware Cycle
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Non-actuating demo timer reported by hardware telemetry. Actual physical relay feedback stays separate (
              <span className="font-semibold text-slate-700">{reading?.relay_status ?? "UNKNOWN"}</span>).
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold tracking-wide uppercase ${
            isLiveOn
              ? "border-emerald-300 bg-emerald-100 text-emerald-800"
              : isLiveOff
                ? "border-red-300 bg-red-100 text-red-800"
                : isOfflineOrStale
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-slate-200 bg-slate-100 text-slate-600"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isLiveOn
                ? "bg-emerald-500"
                : isLiveOff
                  ? "bg-red-500"
                  : isOfflineOrStale
                    ? "bg-amber-500"
                    : "bg-slate-400"
            }`}
          />
          {isLiveOn
            ? "SIMULATED ON"
            : isLiveOff
              ? "SIMULATED OFF"
              : isOfflineOrStale
                ? !isOnline
                  ? "DEVICE OFFLINE (STALE)"
                  : "STALE DEMO DATA"
                : "NOT REPORTED"}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
        <div className="flex items-baseline gap-2 sm:col-span-5">
          <Timer
            className={`h-4 w-4 self-center ${
              isLiveOn ? "text-emerald-600" : isLiveOff ? "text-red-600" : "text-slate-400"
            }`}
          />
          {hasDemoFields && effectiveSeconds !== null ? (
            <>
              <span
                className={`font-mono-num text-3xl font-extrabold tracking-tight ${
                  isOfflineOrStale ? "text-slate-400" : "text-slate-900"
                }`}
              >
                {effectiveSeconds}s
              </span>
              <span className="text-xs font-medium text-slate-500">
                {isOfflineOrStale
                  ? `Last reported ${rawStatus} (${formatShortTime(reading?.timestamp, timezone)})`
                  : `remaining in simulated ${rawStatus} phase`}
              </span>
            </>
          ) : (
            <span className="text-xs font-medium text-slate-500">
              {!isOnline
                ? "Device offline — enable optional demo fields on firmware to display the 30s cycle."
                : "Optional relay_demo_status / relay_demo_remaining_seconds fields not present in current telemetry."}
            </span>
          )}
        </div>

        <div className="space-y-1.5 sm:col-span-7">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {isOfflineOrStale
                ? "Countdown paused while telemetry is offline/stale"
                : hasDemoFields
                  ? "Live automatic refresh (~2.5s poll, no reload)"
                  : "Awaiting optional firmware demo fields"}
            </span>
            <span className="font-mono-num font-semibold text-slate-700">
              {effectiveSeconds !== null ? `${effectiveSeconds} / ${CYCLE_DURATION_SECONDS} s` : "-- / 30 s"}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/70">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isLiveOn
                  ? "bg-emerald-500"
                  : isLiveOff
                    ? "bg-red-500"
                    : isOfflineOrStale
                      ? "bg-amber-400"
                      : "bg-slate-300"
              }`}
              style={{ width: `${hasDemoFields ? progressPct : 0}%` }}
            />
          </div>
        </div>
      </div>
    </motion.section>
  );
}
