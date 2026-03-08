"use client";

import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type MonitoringResponse = {
  summary?: {
    ai_requests_30d: number;
    total_tokens_30d: number;
    estimated_cost_usd_30d: number;
    openai_api_errors_30d: number;
    stripe_webhook_errors_30d: number;
  };
  tokens_per_user_top10?: Array<{ user_id: string; tokens: number }>;
  expensive_users_top10?: Array<{ user_id: string; cost: number }>;
  daily_series?: Array<{ date: string; requests: number; tokens: number; cost: number }>;
  error?: string;
};

export default function AdminMonitoringPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<MonitoringResponse>({});

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/monitoring");
      const payload = (await response.json().catch(() => ({}))) as MonitoringResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load monitoring.");
      }
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load monitoring.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const summary = data.summary ?? {
    ai_requests_30d: 0,
    total_tokens_30d: 0,
    estimated_cost_usd_30d: 0,
    openai_api_errors_30d: 0,
    stripe_webhook_errors_30d: 0,
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Monitoring</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Cost & Usage Monitoring</h2>
        <p className="mt-1 text-sm text-slate-400">
          Detect request spikes, token growth, and operational risks quickly.
        </p>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">AI Requests (30d)</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">{summary.ai_requests_30d}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Tokens (30d)</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">{summary.total_tokens_30d}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Estimated Cost</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">
            USD {summary.estimated_cost_usd_30d.toFixed(4)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">AI Provider Errors</p>
          <p className="mt-2 text-xl font-semibold text-red-200">{summary.openai_api_errors_30d}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Stripe Errors</p>
          <p className="mt-2 text-xl font-semibold text-amber-200">
            {summary.stripe_webhook_errors_30d}
          </p>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Daily token usage</p>
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.daily_series ?? []}>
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
                <Line type="monotone" dataKey="tokens" stroke="#34d399" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Daily API cost</p>
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.daily_series ?? []}>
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
                <Line type="monotone" dataKey="cost" stroke="#60a5fa" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Top 10 users by tokens</p>
          <div className="mt-3 space-y-2">
            {(data.tokens_per_user_top10 ?? []).map((row) => (
              <div
                key={row.user_id}
                className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300"
              >
                {row.user_id} | {row.tokens} tokens
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Top 10 expensive users</p>
          <div className="mt-3 space-y-2">
            {(data.expensive_users_top10 ?? []).map((row) => (
              <div
                key={row.user_id}
                className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300"
              >
                {row.user_id} | USD {row.cost.toFixed(6)}
              </div>
            ))}
          </div>
        </div>
      </section>

      {loading ? <p className="text-xs text-slate-500">Loading monitoring data...</p> : null}
    </div>
  );
}

