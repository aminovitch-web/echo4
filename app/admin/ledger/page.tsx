"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type LedgerRow = {
  id: number;
  user_id: string | null;
  operation: string | null;
  reason: string | null;
  source: string | null;
  credits_delta: number | null;
  balance_before: number | null;
  balance_after: number | null;
  stripe_event_id: string | null;
  stripe_reference: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
  has_mismatch?: boolean;
};

type LedgerResponse = {
  rows?: LedgerRow[];
  error?: string;
};

export default function AdminLedgerPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [userId, setUserId] = useState("");
  const [type, setType] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (userId.trim()) params.set("user_id", userId.trim());
      if (type.trim()) params.set("type", type.trim());
      if (fromDate) params.set("from", new Date(`${fromDate}T00:00:00.000Z`).toISOString());
      if (toDate) params.set("to", new Date(`${toDate}T23:59:59.999Z`).toISOString());
      params.set("limit", "300");
      const response = await fetch(`/api/admin/ledger?${params.toString()}`);
      const payload = (await response.json().catch(() => ({}))) as LedgerResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load ledger.");
      }
      setRows(Array.isArray(payload.rows) ? payload.rows : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load ledger.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, type, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onFilterSubmit = (event: FormEvent) => {
    event.preventDefault();
    void load();
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Ledger</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Global Credit Ledger</h2>
        <p className="mt-1 text-sm text-slate-400">
          Immutable timeline of all credit operations with mismatch detection.
        </p>
      </header>

      <form
        onSubmit={onFilterSubmit}
        className="grid gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 sm:grid-cols-2 xl:grid-cols-5"
      >
        <input
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
          placeholder="User ID"
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <input
          value={type}
          onChange={(event) => setType(event.target.value)}
          placeholder="Type (credit_grant, credit_debit...)"
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <input
          type="date"
          value={fromDate}
          onChange={(event) => setFromDate(event.target.value)}
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <input
          type="date"
          value={toDate}
          onChange={(event) => setToDate(event.target.value)}
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
        >
          Apply Filters
        </button>
      </form>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </div>
      ) : null}

      <section className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/70">
        <table className="min-w-full text-left text-xs text-slate-300">
          <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase tracking-[0.12em] text-slate-500">
            <tr>
              <th className="px-3 py-2">User</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Amount</th>
              <th className="px-3 py-2">Before</th>
              <th className="px-3 py-2">After</th>
              <th className="px-3 py-2">Stripe Event</th>
              <th className="px-3 py-2">Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={`border-b border-slate-800/80 ${
                  row.has_mismatch ? "bg-red-500/10" : "bg-transparent"
                }`}
              >
                <td className="px-3 py-2 align-top">{row.user_id ?? "-"}</td>
                <td className="px-3 py-2 align-top">{row.operation ?? row.reason ?? "-"}</td>
                <td className="px-3 py-2 align-top">
                  <span
                    className={
                      (row.credits_delta ?? 0) > 0
                        ? "text-emerald-200"
                        : (row.credits_delta ?? 0) < 0
                          ? "text-red-200"
                          : "text-slate-200"
                    }
                  >
                    {(row.credits_delta ?? 0) > 0 ? "+" : ""}
                    {row.credits_delta ?? 0}
                  </span>
                </td>
                <td className="px-3 py-2 align-top">{row.balance_before ?? "-"}</td>
                <td className="px-3 py-2 align-top">{row.balance_after ?? "-"}</td>
                <td className="px-3 py-2 align-top">{row.stripe_event_id ?? "-"}</td>
                <td className="px-3 py-2 align-top">
                  {row.created_at ? new Date(row.created_at).toLocaleString() : "-"}
                  {row.has_mismatch ? (
                    <div className="mt-1 text-[10px] uppercase tracking-[0.1em] text-red-200">
                      mismatch
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-center text-slate-500">
                  {loading ? "Loading ledger..." : "No ledger entries found."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
