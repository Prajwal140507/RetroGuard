import { Bell } from "lucide-react";
import { motion } from "motion/react";

interface NotificationBellProps {
  count: number;
  onClick: () => void;
}

export function NotificationBell({ count, onClick }: NotificationBellProps) {
  const hasUnread = count > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Alerts (${count} active unacknowledged)`}
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xs transition hover:border-emerald-300 hover:text-emerald-700 active:scale-95"
    >
      <motion.span
        animate={hasUnread ? { rotate: [0, -10, 10, -8, 8, 0] } : undefined}
        transition={{ duration: 0.7, repeat: hasUnread ? Infinity : 0, repeatDelay: 4 }}
      >
        <Bell className="h-5 w-5" />
      </motion.span>
      {hasUnread && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white shadow-xs">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
