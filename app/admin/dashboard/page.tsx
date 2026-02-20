"use client";

import { useEffect, useMemo, useState } from "react";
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

type DashboardResponse = {
  widgets?: {
    mrr: number;
    total_revenue: number;
    active_subscribers: number;
    new_subscriptions_30d: number;
    cancellations_30d: number;
    churn_rate_percent: number;
  };
  revenue_series?: Array<{ date: string; revenue: number }>;
  subscription_growth_series?: Array<{ date: string; subscriptions: number }>;
  error?: string;
};

const currency = (value: number | null | undefined) => `EUR ${Number(value ?? 0).toFixed(2)}`;

const WidgetCard = ({
  label,
  value,
}: {
  label: string;
  value: string;
}) => (
  <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
    <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{label}</p>
    <p className="mt-2 text-2xl font-semibold text-slate-100">{value}</p>
  </div>
);

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<DashboardResponse>({});

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/dashboard", { method: "GET" });
      const payload = (await response.json().catch(() => ({}))) as DashboardResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load dashboard.");
      }
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const widgets = useMemo(
    () =>
      data.widgets ?? {
        mrr: 0,
        total_revenue: 0,
        active_subscribers: 0,
        new_subscriptions_30d: 0,
        cancellations_30d: 0,
        churn_rate_percent: 0,
      },
    [data.widgets]
  );

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Dashboard</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Revenue Overview</h2>
        <p className="mt-1 text-sm text-slate-400">
          MRR, growth, churn and subscription traction at a glance.
        </p>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <WidgetCard label="Current MRR" value={currency(widgets.mrr)} />
        <WidgetCard label="Total Revenue" value={currency(widgets.total_revenue)} />
        <WidgetCard label="Active Subscribers" value={String(widgets.active_subscribers)} />
        <WidgetCard label="New Subs (30d)" value={String(widgets.new_subscriptions_30d)} />
        <WidgetCard label="Cancellations (30d)" value={String(widgets.cancellations_30d)} />
        <WidgetCard label="Churn Rate" value={`${widgets.churn_rate_percent.toFixed(2)}%`} />
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Revenue over time</p>
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.revenue_series ?? []}>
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
                <Line
                  type="monotone"
                  dataKey="revenue"
                  stroke="#34d399"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Subscription growth</p>
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.subscription_growth_series ?? []}>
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
                <Bar dataKey="subscriptions" fill="#10b981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {loading ? <p className="text-xs text-slate-500">Loading dashboard...</p> : null}
    </div>
  );
}

