import { motion } from "motion/react";
import { Cloud, CloudOff, Radio, Wifi, WifiOff } from "lucide-react";

interface ConnectivityBadgesProps {
  backendConnected: boolean;
  deviceOnline: boolean;
  isSyncing: boolean;
  isDemo: boolean;
  isStale: boolean;
  isCachedFallback: boolean;
}

export function ConnectivityBadges({
  backendConnected,
  deviceOnline,
  isSyncing,
  isDemo,
  isStale,
  isCachedFallback,
}: ConnectivityBadgesProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Mode indicator */}
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
          isDemo
            ? "border-violet-200 bg-violet-50 text-violet-700"
            : "border-emerald-200 bg-emerald-50 text-emerald-700"
        }`}
      >
        <Radio className="h-3.5 w-3.5" />
        {isDemo ? "DEMO MODE (Virtual Arduino)" : "LIVE HARDWARE"}
      </span>

      {/* Device Wi-Fi / telemetry link */}
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
          deviceOnline
            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
            : "border-red-200 bg-red-50 text-red-700"
        }`}
      >
        {deviceOnline ? (
          <motion.span
            animate={{ opacity: [1, 0.45, 1] }}
            transition={{ duration: 1.8, repeat: Infinity }}
            className="inline-flex items-center"
          >
            <Wifi className="h-3.5 w-3.5" />
          </motion.span>
        ) : (
          <WifiOff className="h-3.5 w-3.5" />
        )}
        {deviceOnline ? "Device Online" : "Device Offline"}
      </span>

      {/* Cloud / Backend Sync */}
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
          backendConnected
            ? "border-sky-200 bg-sky-50 text-sky-700"
            : "border-amber-200 bg-amber-50 text-amber-800"
        }`}
      >
        {backendConnected ? (
          <motion.span
            animate={isSyncing ? { scale: [1, 1.15, 1] } : undefined}
            transition={{ duration: 0.7, repeat: isSyncing ? Infinity : 0 }}
            className="inline-flex items-center"
          >
            <Cloud className="h-3.5 w-3.5" />
          </motion.span>
        ) : (
          <CloudOff className="h-3.5 w-3.5" />
        )}
        {backendConnected ? (isSyncing ? "Syncing API" : "API Connected") : "API Offline"}
      </span>

      {(isStale || isCachedFallback) && (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
          {isCachedFallback ? "Cached Offline Snapshot" : "Stale Reading"}
        </span>
      )}
    </div>
  );
}
