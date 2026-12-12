import { useEffect } from "react";
import { motion } from "motion/react";
import { AnimatedLogo } from "./AnimatedLogo";

interface SplashScreenProps {
  onComplete: () => void;
  backendConnected: boolean;
}

export function SplashScreen({ onComplete, backendConnected }: SplashScreenProps) {
  useEffect(() => {
    const timer = window.setTimeout(onComplete, 1850);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      transition={{ duration: 0.45, ease: "easeInOut" }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#F8FAFC] px-6"
    >
      {/* Subtle bright ambient gradients */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-emerald-200/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-sky-200/45 blur-3xl" />
      <div className="pointer-events-none absolute top-1/3 right-1/4 h-64 w-64 rounded-full bg-violet-200/30 blur-3xl" />

      <div className="relative flex flex-col items-center text-center">
        <motion.div
          initial={{ scale: 0.78, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        >
          <AnimatedLogo size={88} pulse />
        </motion.div>

        {/* Animated electrical pulse line */}
        <svg className="mt-6 h-10 w-56" viewBox="0 0 220 40" fill="none" aria-hidden="true">
          <path
            d="M4 20 H56 L68 8 L78 33 L90 12 L99 26 L108 20 H216"
            stroke="#E2E8F0"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <motion.path
            d="M4 20 H56 L68 8 L78 33 L90 12 L99 26 L108 20 H216"
            stroke="url(#pulseGrad)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0, opacity: 0.4 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 1.25, ease: "easeInOut" }}
          />
          <defs>
            <linearGradient id="pulseGrad" x1="0" y1="0" x2="220" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>
        </svg>

        <motion.h1
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.45 }}
          className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl"
        >
          RETRO<span className="text-emerald-600">GUARD</span>
        </motion.h1>

        <motion.p
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.35, duration: 0.45 }}
          className="mt-1.5 text-sm font-semibold tracking-widest text-blue-600 uppercase"
        >
          Monitor. Protect. Save.
        </motion.p>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.55 }}
          className="mt-4 text-xs text-slate-500"
        >
          The National Institute of Engineering (NIE), Mysuru
        </motion.p>

        <div className="mt-6 flex items-center gap-2 rounded-full border border-slate-200 bg-white/90 px-4 py-1.5 text-xs font-medium text-slate-600 shadow-xs">
          <span
            className={`h-2 w-2 rounded-full ${
              backendConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-400 animate-pulse"
            }`}
          />
          {backendConnected ? "Connected to RetroGuard Backend" : "Initializing telemetry workspace..."}
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="mt-4 text-xs font-medium text-slate-400 underline-offset-4 hover:text-slate-600 hover:underline"
        >
          Skip intro
        </button>
      </div>
    </motion.div>
  );
}
