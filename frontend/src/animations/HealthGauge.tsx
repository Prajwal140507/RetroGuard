import { motion } from "motion/react";
import type { HealthStatus } from "../types/retroguard";
import { AnimatedNumber } from "./AnimatedNumber";

interface HealthGaugeProps {
  score: number | null;
  status: HealthStatus;
  size?: number;
  reducedMotion?: boolean;
}

const STATUS_META: Record<HealthStatus, { label: string; stroke: string; badge: string }> = {
  normal: {
    label: "Normal",
    stroke: "#10B981",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  attention_required: {
    label: "Attention Required",
    stroke: "#F59E0B",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
  },
  critical: {
    label: "Critical",
    stroke: "#EF4444",
    badge: "bg-red-50 text-red-700 border-red-200",
  },
  insufficient_data: {
    label: "Insufficient Data",
    stroke: "#8B5CF6",
    badge: "bg-violet-50 text-violet-700 border-violet-200",
  },
  device_offline: {
    label: "Device Offline",
    stroke: "#94A3B8",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

export function HealthGauge({ score, status, size = 148, reducedMotion = false }: HealthGaugeProps) {
  const meta = STATUS_META[status] || STATUS_META.insufficient_data;
  const strokeWidth = 11;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = score !== null && score !== undefined ? Math.max(0, Math.min(100, score)) : 0;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={strokeWidth}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={meta.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: score === null ? circumference : offset }}
            transition={{ duration: reducedMotion ? 0.01 : 0.75, ease: "easeOut" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-extrabold tracking-tight text-slate-900">
            {score === null ? (
              <span className="text-lg text-slate-400">--</span>
            ) : (
              <AnimatedNumber value={score} decimals={0} reducedMotion={reducedMotion} />
            )}
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {score === null ? "No score" : "out of 100"}
          </span>
        </div>
      </div>

      <span className={`mt-2.5 inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold ${meta.badge}`}>
        {meta.label}
      </span>
    </div>
  );
}
