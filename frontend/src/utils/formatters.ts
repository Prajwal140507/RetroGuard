export function formatTimestamp(iso: string | null | undefined, timeZone = "Asia/Kolkata"): string {
  if (!iso) return "Never";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function formatShortTime(iso: string | null | undefined, timeZone = "Asia/Kolkata"): string {
  if (!iso) return "--";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return "--";
  }
}

export function formatInr(amount: number | null | undefined, decimals = 4): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "₹ --";
  return `₹${amount.toFixed(decimals)}`;
}

export function formatMetric(value: number | null | undefined, unit: string, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return `-- ${unit}`;
  return `${value.toFixed(decimals)} ${unit}`;
}

export function formatRelativeAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "No signal yet";
  if (seconds < 3) return "Just now";
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
}
