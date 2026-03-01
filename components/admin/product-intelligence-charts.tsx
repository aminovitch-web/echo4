"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type SeriesPoint = {
  date: string;
  value: number;
};

type RetentionPoint = {
  date: string;
  d1_retention_pct: number;
  cohort_users: number;
};

type HistogramPoint = {
  bucket: string;
  count: number;
};

const tooltipStyle = {
  background: "#020617",
  borderColor: "rgba(16,185,129,0.35)",
  color: "#e2e8f0",
};

export function SeriesLineChart({
  data,
  valueLabel,
  color = "#34d399",
}: {
  data: SeriesPoint[];
  valueLabel: string;
  color?: string;
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid stroke="rgba(148,163,184,0.15)" vertical={false} />
          <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} />
          <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number) => [value, valueLabel]}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RetentionLineChart({ data }: { data: RetentionPoint[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid stroke="rgba(148,163,184,0.15)" vertical={false} />
          <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} />
          <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value: number, name: string) => [value, name]}
          />
          <Line
            type="monotone"
            dataKey="d1_retention_pct"
            stroke="#34d399"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            name="D1 retention %"
          />
          <Line
            type="monotone"
            dataKey="cohort_users"
            stroke="#60a5fa"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            name="Cohort users"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HistogramBarChart({ data }: { data: HistogramPoint[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid stroke="rgba(148,163,184,0.15)" vertical={false} />
          <XAxis dataKey="bucket" tick={{ fill: "#94a3b8", fontSize: 11 }} />
          <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
          <Tooltip contentStyle={tooltipStyle} />
          <Bar
            dataKey="count"
            fill="#10b981"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

