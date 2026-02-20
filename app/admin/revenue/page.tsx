"use client";

import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type RevenueResponse = {
  widgets?: {
    mrr: number;
    total_revenue: number;
    active_subscribers: number;
    new_subscriptions_30d: number;
    cancellations_30d: number;
    churn_rate_percent: number;
  };
  revenue_series?: Array<{ date: string; revenue: number }>;
  plan_breakdown?: Array<{ plan: string; subscribers: number; mrr: number }>;
  error?: string;
};

const formatCurrency = (value: number | null | undefined) => `EUR ${Number(value ?? 0).toFixed(2)}`;

export default function AdminRevenuePage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<RevenueResponse>({});

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/revenue");
      const payload = (await response.json().catch(() => ({}))) as RevenueResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load revenue.");
      }
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load revenue.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Revenue</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Revenue Analytics</h2>
        <p className="mt-1 text-sm text-slate-400">
          MRR trends and plan-level performance in one view.
        </p>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Revenue trend</p>
          <div className="mt-3 h-80">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenue_series ?? []}>
                <defs>
                  <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#34d399" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#34d399" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(148,163,184,0.15)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    background: "#020617",
                    borderColor: "rgba(16,185,129,0.35)",
                    color: "#e2e8f0",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#34d399"
                  fillOpacity={1}
                  fill="url(#revenueFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Plan breakdown</p>
          <div className="mt-3 space-y-2">
            {(data.plan_breakdown ?? []).map((row) => (
              <div
                key={row.plan}
                className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2"
              >
                <p className="text-sm font-medium text-slate-100">{row.plan}</p>
                <p className="mt-1 text-xs text-slate-400">
                  Subscribers: {row.subscribers} | MRR: {formatCurrency(row.mrr)}
                </p>
              </div>
            ))}
            {(data.plan_breakdown ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No plan data available.</p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Current MRR</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">
            {formatCurrency(data.widgets?.mrr)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Total Revenue</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">
            {formatCurrency(data.widgets?.total_revenue)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Churn (30d)</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">
            {Number(data.widgets?.churn_rate_percent ?? 0).toFixed(2)}%
          </p>
        </div>
      </section>

      {loading ? <p className="text-xs text-slate-500">Loading revenue analytics...</p> : null}
    </div>
  );
}

