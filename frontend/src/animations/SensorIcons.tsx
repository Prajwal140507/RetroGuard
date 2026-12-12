import { motion } from "motion/react";

export function VoltageIcon({ active = true, alert = false }: { active?: boolean; alert?: boolean }) {
  const color = alert ? "#EF4444" : "#3B82F6";
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill={alert ? "#FEF2F2" : "#EFF6FF"} />
      <motion.path
        d="M15.5 6L9 15H14L12.5 22L19 13H14L15.5 6Z"
        fill={color}
        animate={active ? { scale: [1, 1.09, 1], opacity: [0.9, 1, 0.9] } : undefined}
        transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
        style={{ originX: "14px", originY: "14px" }}
      />
    </svg>
  );
}

export function CurrentFlowIcon({ flowing = true, alert = false }: { flowing?: boolean; alert?: boolean }) {
  const color = alert ? "#EF4444" : "#8B5CF6";
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill={alert ? "#FEF2F2" : "#F5F3FF"} />
      <path d="M5 14H23" stroke={color} strokeWidth="2" strokeLinecap="round" opacity="0.35" />
      <motion.circle
        cy="14"
        r="2.4"
        fill={color}
        animate={flowing ? { cx: [6, 22], opacity: [0.2, 1, 0.2] } : { cx: 14, opacity: 0.4 }}
        transition={flowing ? { duration: 1.1, repeat: Infinity, ease: "linear" } : undefined}
      />
      <motion.circle
        cy="14"
        r="2"
        fill={color}
        animate={flowing ? { cx: [6, 22], opacity: [0.1, 0.85, 0.1] } : { cx: 14, opacity: 0 }}
        transition={flowing ? { duration: 1.1, delay: 0.55, repeat: Infinity, ease: "linear" } : undefined}
      />
    </svg>
  );
}

export function ThermometerIcon({
  temperatureC = 28,
  thresholdC = 45,
}: {
  temperatureC?: number | null;
  thresholdC?: number;
}) {
  const temp = temperatureC ?? 25;
  const ratio = Math.max(0.15, Math.min(1, (temp - 15) / (thresholdC + 15 - 15)));
  const isHot = temp > thresholdC;
  const color = isHot ? "#EF4444" : temp > thresholdC - 6 ? "#F59E0B" : "#10B981";
  const fillHeight = 11 * ratio;
  const yStart = 17 - fillHeight;

  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill={isHot ? "#FEF2F2" : "#ECFDF5"} />
      <rect x="11.5" y="5.5" width="5" height="13" rx="2.5" stroke="#64748B" strokeWidth="1.5" fill="#FFFFFF" />
      <motion.rect
        x="12.8"
        width="2.4"
        rx="1.2"
        fill={color}
        animate={{ y: yStart, height: fillHeight + 1 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      />
      <circle cx="14" cy="19.5" r="3.4" fill={color} stroke="#FFFFFF" strokeWidth="1" />
    </svg>
  );
}

export function VibrationWaveIcon({ vibrationG = 0.08, warningG = 0.25 }: { vibrationG?: number | null; warningG?: number }) {
  const vib = vibrationG ?? 0;
  const isHigh = vib >= warningG;
  const color = vib >= warningG * 2 ? "#EF4444" : isHigh ? "#F59E0B" : "#10B981";
  const amp = Math.min(4.5, Math.max(1.2, vib * 7));

  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill={isHigh ? "#FFFBEB" : "#ECFDF5"} />
      <motion.path
        d={`M5 14 Q8 ${14 - amp} 11 14 T17 14 T23 14`}
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        fill="none"
        animate={vib > 0.01 ? { y: [-0.8, 0.8, -0.8] } : undefined}
        transition={{ duration: Math.max(0.22, 0.7 - vib), repeat: Infinity, ease: "easeInOut" }}
      />
    </svg>
  );
}
