import type { ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { Line, LineChart, ResponsiveContainer } from "recharts";
import { AnimatedNumber } from "../animations/AnimatedNumber";

export type SensorCardTone = "mint" | "sky" | "lavender" | "champagne";
export type SensorStateLevel = "normal" | "warning" | "critical" | "muted";

interface SensorCardProps {
  title: string;
  value: number | null | undefined;
  unit: string;
  decimals?: number;
  icon: ReactNode;
  tone?: SensorCardTone;
  statusLabel: string;
  statusLevel: SensorStateLevel;
  trend?: "up" | "down" | "flat";
  sparklineData?: Array<{ idx: number; val: number }>;
  sparklineColor?: string;
  subtitle?: string;
  isStale?: boolean;
  reducedMotion?: boolean;
  delayIndex?: number;
}

const TONE_CLASS: Record<SensorCardTone, string> = {
  mint: "rg-surface-mint",
  sky: "rg-surface-sky",
  lavender: "rg-surface-lavender",
  champagne: "rg-surface-champagne",
};

const LEVEL_BADGE: Record<SensorStateLevel, string> = {
  normal: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  critical: "bg-red-50 text-red-700 border-red-200",
  muted: "bg-slate-100 text-slate-500 border-slate-200",
};

export function SensorCard({
  title,
  value,
  unit,
  decimals = 2,
  icon,
  tone = "mint",
  statusLabel,
  statusLevel,
  trend = "flat",
  sparklineData = [],
  sparklineColor = "#10B981",
  subtitle,
  isStale = false,
  reducedMotion = false,
  delayIndex = 0,
}: SensorCardProps) {
  const TrendIcon = trend === "up" ? ArrowUpRight : trend === "down" ? ArrowDownRight : ArrowRight;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0.01 : 0.32, delay: reducedMotion ? 0 : delayIndex * 0.05 }}
      whileHover={reducedMotion ? undefined : { y: -2 }}
      className={`rg-card ${TONE_CLASS[tone]} relative flex flex-col justify-between overflow-hidden p-4 transition-shadow hover:shadow-md`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white shadow-2xs ring-1 ring-slate-100">
            {icon}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold tracking-wide text-slate-500 uppercase">{title}</p>
            {subtitle && <p className="truncate text-[11px] text-slate-400">{subtitle}</p>}
          </div>
        </div>

        <span className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${LEVEL_BADGE[statusLevel]}`}>
          {statusLabel}
        </span>
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className={`text-2xl font-bold tracking-tight ${isStale ? "text-slate-400" : "text-slate-900"}`}>
              <AnimatedNumber
                value={isStale ? null : value}
                decimals={decimals}
                fallback="--"
                reducedMotion={reducedMotion}
              />
            </span>
            <span className="text-xs font-semibold text-slate-500">{unit}</span>
          </div>
          <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <TrendIcon className="h-3.5 w-3.5 text-slate-400" />
            <span>{isStale ? "Stale / offline" : trend === "up" ? "Rising" : trend === "down" ? "Falling" : "Steady"}</span>
          </div>
        </div>

        {sparklineData.length >= 2 && (
          <div className="h-11 w-24 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sparklineData}>
                <Line
                  type="monotone"
                  dataKey="val"
                  stroke={isStale ? "#94A3B8" : sparklineColor}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </motion.div>
  );
}
