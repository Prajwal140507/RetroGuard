import { motion } from "motion/react";

interface MotorIllustrationProps {
  operatingStatus: "RUNNING" | "IDLE" | "STANDBY" | "FAULT" | "OFFLINE" | string;
  relayStatus: "ON" | "OFF" | "UNKNOWN" | string;
  vibrationG?: number | null;
  temperatureC?: number | null;
  size?: "sm" | "md" | "lg";
}

export function MotorIllustration({
  operatingStatus,
  relayStatus,
  vibrationG,
  temperatureC,
  size = "md",
}: MotorIllustrationProps) {
  const isOnline = operatingStatus !== "OFFLINE";
  const isRunning =
    isOnline &&
    relayStatus !== "OFF" &&
    (operatingStatus === "RUNNING" || (operatingStatus === "FAULT" && relayStatus === "ON"));
  const isFault = operatingStatus === "FAULT" || (vibrationG !== null && vibrationG !== undefined && vibrationG >= 0.5);
  const isWarm = temperatureC !== null && temperatureC !== undefined && temperatureC >= 45;

  const boxSize = size === "lg" ? "h-44 w-44" : size === "sm" ? "h-24 w-24" : "h-32 w-32";

  const ringColor = !isOnline
    ? "stroke-slate-300"
    : isFault
      ? "stroke-red-500"
      : isWarm
        ? "stroke-amber-500"
        : isRunning
          ? "stroke-emerald-500"
          : "stroke-blue-400";

  const shakeAnimate = isRunning && isFault ? { x: [-1.5, 1.5, -1.5, 1.5, 0] } : undefined;

  return (
    <div className="relative flex flex-col items-center justify-center">
      <motion.div
        animate={shakeAnimate}
        transition={{ duration: 0.25, repeat: Infinity }}
        className={`relative flex items-center justify-center ${boxSize}`}
      >
        {/* Outer soft aura */}
        {isRunning && (
          <motion.div
            aria-hidden="true"
            className={`absolute inset-1 rounded-full ${isFault ? "bg-red-400/15" : "bg-emerald-400/15"}`}
            animate={{ scale: [1, 1.08, 1], opacity: [0.5, 0.2, 0.5] }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          />
        )}

        <svg viewBox="0 0 140 140" className="h-full w-full" aria-label={`Motor illustration (${operatingStatus})`}>
          {/* Motor housing */}
          <circle cx="70" cy="70" r="56" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="3" />
          <circle
            cx="70"
            cy="70"
            r="49"
            fill="none"
            className={ringColor}
            strokeWidth="4"
            strokeDasharray={isOnline ? "none" : "6 6"}
          />

          {/* Stator cooling fins */}
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="70"
              y1="14"
              x2="70"
              y2="21"
              stroke="#94A3B8"
              strokeWidth="2.5"
              strokeLinecap="round"
              transform={`rotate(${deg} 70 70)`}
            />
          ))}

          {/* Spinning rotor blades */}
          <motion.g
            style={{ transformOrigin: "70px 70px", transformBox: "view-box" }}
            animate={
              isRunning
                ? { rotate: 360 }
                : operatingStatus === "IDLE"
                  ? { rotate: [0, 8, 0] }
                  : { rotate: 0 }
            }
            transition={
              isRunning
                ? { duration: isFault ? 0.65 : 1.15, repeat: Infinity, ease: "linear" }
                : { duration: 3, repeat: Infinity, ease: "easeInOut" }
            }
          >
            <circle cx="70" cy="70" r="30" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="2" />
            {[0, 60, 120, 180, 240, 300].map((angle) => (
              <path
                key={angle}
                d="M70 43 C77 50, 77 61, 70 66 C65 61, 65 50, 70 43 Z"
                fill={!isOnline ? "#CBD5E1" : isFault ? "#EF4444" : isRunning ? "#10B981" : "#3B82F6"}
                opacity="0.88"
                transform={`rotate(${angle} 70 70)`}
              />
            ))}
            <circle cx="70" cy="70" r="10" fill="#0F172A" />
            <circle cx="70" cy="70" r="4" fill="#FFFFFF" />
          </motion.g>
        </svg>
      </motion.div>

      <div className="mt-2 flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-0.5 text-[11px] font-semibold text-slate-700 shadow-2xs">
        <span
          className={`h-2 w-2 rounded-full ${
            !isOnline
              ? "bg-slate-400"
              : isFault
                ? "bg-red-500 animate-ping"
                : isRunning
                  ? "bg-emerald-500 animate-pulse"
                  : "bg-blue-500"
          }`}
        />
        <span>{operatingStatus}</span>
        <span className="text-slate-300">•</span>
        <span className={relayStatus === "ON" ? "text-emerald-600" : "text-slate-500"}>Relay {relayStatus}</span>
      </div>
    </div>
  );
}
