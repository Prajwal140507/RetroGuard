import { useEffect, useRef, useState } from "react";

interface AnimatedNumberProps {
  value: number | null | undefined;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  fallback?: string;
  reducedMotion?: boolean;
}

export function AnimatedNumber({
  value,
  decimals = 2,
  prefix = "",
  suffix = "",
  fallback = "--",
  reducedMotion = false,
}: AnimatedNumberProps) {
  const [display, setDisplay] = useState<number | null>(value ?? null);
  const prevRef = useRef<number>(value ?? 0);

  useEffect(() => {
    if (value === null || value === undefined || Number.isNaN(value)) {
      setDisplay(null);
      return;
    }

    if (reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const startVal = prevRef.current;
    const endVal = value;
    const duration = 420;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (endVal - startVal) * eased;
      setDisplay(current);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, reducedMotion]);

  if (display === null || display === undefined || Number.isNaN(display)) {
    return <span className="font-mono-num">{fallback}</span>;
  }

  return (
    <span className="font-mono-num">
      {prefix}
      {display.toFixed(decimals)}
      {suffix}
    </span>
  );
}
