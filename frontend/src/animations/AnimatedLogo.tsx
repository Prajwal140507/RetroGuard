import { motion } from "motion/react";

interface AnimatedLogoProps {
  size?: number;
  pulse?: boolean;
}

export function AnimatedLogo({ size = 40, pulse = true }: AnimatedLogoProps) {
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      {pulse && (
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 rounded-2xl bg-emerald-400/25"
          animate={{ scale: [1, 1.18, 1], opacity: [0.45, 0.1, 0.45] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
        />
      )}
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        initial={{ scale: 0.92, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className="relative drop-shadow-sm"
      >
        <defs>
          <linearGradient id="rgLogoGrad" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="55%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="18" fill="url(#rgLogoGrad)" />
        <path
          d="M32 11L49 18.5V31.5C49 42.3 41.7 50.8 32 54C22.3 50.8 15 42.3 15 31.5V18.5L32 11Z"
          fill="rgba(255,255,255,0.16)"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <motion.path
          d="M34.5 21L24 34H32L29.5 44L40 31H32L34.5 21Z"
          fill="#FFFFFF"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeLinejoin="round"
          animate={pulse ? { opacity: [1, 0.72, 1] } : undefined}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
        />
      </motion.svg>
    </div>
  );
}
