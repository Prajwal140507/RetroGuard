import type { ReactNode } from "react";
import { motion } from "motion/react";
import { AlertTriangle, CheckCircle2, Inbox, Info } from "lucide-react";

export function LoadingSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="rg-card p-4 animate-pulse">
          <div className="flex items-center justify-between">
            <div className="h-9 w-9 rounded-xl bg-slate-200" />
            <div className="h-5 w-16 rounded-full bg-slate-200" />
          </div>
          <div className="mt-4 h-7 w-28 rounded-lg bg-slate-200" />
          <div className="mt-2 h-4 w-20 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function EmptyStateCard({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="rg-card rg-surface-sky flex flex-col items-center justify-center px-6 py-10 text-center"
    >
      <motion.div
        animate={{ y: [0, -4, 0] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600"
      >
        <Inbox className="h-6 w-6" />
      </motion.div>
      <h3 className="mt-3 font-display text-base font-bold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </motion.div>
  );
}

export function StatusBanner({
  tone,
  title,
  message,
}: {
  tone: "warning" | "error" | "success" | "info";
  title: string;
  message: string;
}) {
  const styles =
    tone === "error"
      ? "border-red-200 bg-red-50/90 text-red-900"
      : tone === "success"
        ? "border-emerald-200 bg-emerald-50/90 text-emerald-900"
        : tone === "info"
          ? "border-sky-200 bg-sky-50/90 text-sky-900"
          : "border-amber-200 bg-amber-50/90 text-amber-900";
  const Icon = tone === "success" ? CheckCircle2 : tone === "info" ? Info : AlertTriangle;

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-2xs ${styles}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-xs opacity-90">{message}</p>
      </div>
    </motion.div>
  );
}
