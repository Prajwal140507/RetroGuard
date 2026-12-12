import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface TelemetryChartProps {
  title: string;
  unit: string;
  color: string;
  data: Array<{ time: string; value: number | null }>;
  threshold?: number;
  thresholdLabel?: string;
  height?: number;
}

export function TelemetryChart({
  title,
  unit,
  color,
  data,
  threshold,
  thresholdLabel,
  height = 210,
}: TelemetryChartProps) {
  const gradId = `grad-${title.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const validVals = data.map((d) => d.value).filter((v): v is number => v !== null && v !== undefined);
  const latestVal = validVals.length > 0 ? validVals[validVals.length - 1] : null;
  const minVal = validVals.length > 0 ? Math.min(...validVals) : null;
  const maxVal = validVals.length > 0 ? Math.max(...validVals) : null;

  return (
    <div className="rg-card p-4" role="region" aria-label={`${title} telemetry chart`}>
      <p className="sr-only">
        {title} chart in {unit}: {validVals.length} valid readings. Latest: {latestVal ?? "unavailable"}, Min:{" "}
        {minVal ?? "unavailable"}, Max: {maxVal ?? "unavailable"}.
      </p>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">Measured in {unit}</p>
        </div>
        {threshold !== undefined && (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
            {thresholdLabel || "Threshold"}: {threshold} {unit}
          </span>
        )}
      </div>

      {data.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-400" style={{ height }}>
          Waiting for valid telemetry samples...
        </div>
      ) : (
        <div style={{ width: "100%", height }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={color} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#64748B" }} minTickGap={22} />
              <YAxis tick={{ fontSize: 10, fill: "#64748B" }} width={46} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: "12px",
                  border: "1px solid #E2E8F0",
                  fontSize: "12px",
                }}
                formatter={(val: unknown) => [`${val ?? "--"} ${unit}`, title]}
              />
              {threshold !== undefined && (
                <ReferenceLine y={threshold} stroke="#F59E0B" strokeDasharray="4 4" strokeWidth={1.5} />
              )}
              <Area
                type="monotone"
                dataKey="value"
                stroke={color}
                strokeWidth={2.2}
                fill={`url(#${gradId})`}
                connectNulls={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
