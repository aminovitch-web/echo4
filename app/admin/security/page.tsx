"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type SecurityEventRow = {
  id: string;
  user_id: string | null;
  event_type: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
};

type SecurityResponse = {
  page?: number;
  per_page?: number;
  include_e2e?: boolean;
  rows?: SecurityEventRow[];
  error?: string;
};

const formatDate = (value: string | null) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString();
};

const formatIp = (value: string | null) => {
  if (!value || value.trim().length === 0) {
    return "-";
  }

  const raw = value.trim();

  if (raw === "::1") {
    return "127.0.0.1 (localhost)";
  }

  const ipv4Mapped = raw.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (ipv4Mapped?.[1]) {
    return ipv4Mapped[1];
  }

  return raw;
};

const prettyJson = (value: unknown) => JSON.stringify(value ?? {}, null, 2);

export default function AdminSecurityPage() {
  const [filters, setFilters] = useState({
    userId: "",
    ip: "",
    eventType: "",
    dateFrom: "",
    dateTo: "",
    includeE2E: false,
  });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(50);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<SecurityEventRow[]>([]);

  const hasNextPage = useMemo(() => rows.length >= perPage, [rows.length, perPage]);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (appliedFilters.userId.trim()) params.set("user_id", appliedFilters.userId.trim());
      if (appliedFilters.ip.trim()) params.set("ip", appliedFilters.ip.trim());
      if (appliedFilters.eventType.trim()) params.set("event_type", appliedFilters.eventType.trim());
      if (appliedFilters.dateFrom.trim()) params.set("date_from", appliedFilters.dateFrom.trim());
      if (appliedFilters.dateTo.trim()) params.set("date_to", appliedFilters.dateTo.trim());
      params.set("include_e2e", appliedFilters.includeE2E ? "true" : "false");
      params.set("page", String(page));
      params.set("per_page", String(perPage));

      const response = await fetch(`/api/admin/security?${params.toString()}`);
      const payload = (await response.json().catch(() => ({}))) as SecurityResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load security logs.");
      }
      setRows(Array.isArray(payload.rows) ? payload.rows : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load security logs.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, perPage, appliedFilters]);

  const onSubmitFilters = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setAppliedFilters(filters);
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Security</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">IP & Security Logs</h2>
        <p className="mt-1 text-sm text-slate-400">
          Authentication and suspicious activity events with IP and device context.
        </p>
      </header>

      <form
        onSubmit={onSubmitFilters}
        className="grid gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 sm:grid-cols-2 xl:grid-cols-7"
      >
        <input
          value={filters.userId}
          onChange={(event) => setFilters((current) => ({ ...current, userId: event.target.value }))}
          placeholder="User ID"
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <input
          value={filters.ip}
          onChange={(event) => setFilters((current) => ({ ...current, ip: event.target.value }))}
          placeholder="IP contains..."
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <select
          value={filters.eventType}
          onChange={(event) =>
            setFilters((current) => ({ ...current, eventType: event.target.value }))
          }
          className="input-base rounded-xl px-3 py-2 text-sm"
        >
          <option value="">All events</option>
          <option value="login_success">login_success</option>
          <option value="login_failed">login_failed</option>
          <option value="password_reset">password_reset</option>
          <option value="token_refresh">token_refresh</option>
          <option value="suspicious_activity">suspicious_activity</option>
          <option value="admin_forced_logout">admin_forced_logout</option>
        </select>
        <input
          value={filters.dateFrom}
          onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))}
          type="datetime-local"
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <input
          value={filters.dateTo}
          onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))}
          type="datetime-local"
          className="input-base rounded-xl px-3 py-2 text-sm"
        />
        <label className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-950/60 px-3 py-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={filters.includeE2E}
            onChange={(event) =>
              setFilters((current) => ({ ...current, includeE2E: event.target.checked }))
            }
            className="h-4 w-4 accent-emerald-400"
          />
          Include E2E events
        </label>
        <button
          type="submit"
          className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/25"
        >
          Apply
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
              <th className="px-3 py-2">Timestamp</th>
              <th className="px-3 py-2">Event</th>
              <th className="px-3 py-2">User</th>
              <th className="px-3 py-2">IP</th>
              <th className="px-3 py-2">User Agent</th>
              <th className="px-3 py-2">Payload</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-800/80 align-top">
                <td className="px-3 py-2">{formatDate(row.created_at)}</td>
                <td className="px-3 py-2">{row.event_type ?? "-"}</td>
                <td className="px-3 py-2 break-all">{row.user_id ?? "-"}</td>
                <td className="px-3 py-2" title={row.ip_address ?? ""}>
                  {formatIp(row.ip_address)}
                </td>
                <td className="px-3 py-2 max-w-[260px] truncate" title={row.user_agent ?? ""}>
                  {row.user_agent ?? "-"}
                </td>
                <td className="px-3 py-2">
                  <details className="rounded-lg border border-slate-800 bg-slate-900/80 p-2">
                    <summary className="cursor-pointer text-[11px] text-slate-300">JSON</summary>
                    <pre className="mt-2 max-w-[420px] overflow-x-auto text-[10px] text-slate-300">
                      {prettyJson(row.metadata)}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                  {loading
                    ? "Loading security logs..."
                    : appliedFilters.includeE2E
                    ? "No security events found."
                    : "No non-E2E security events found. Enable 'Include E2E events' to view automated test activity."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <p className="text-xs text-slate-400">
          Page {page}
          {!appliedFilters.includeE2E ? " | E2E events hidden" : " | E2E events visible"}
        </p>
        <div className="flex items-center gap-2">
          <select
            value={String(perPage)}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10);
              setPerPage(Number.isFinite(parsed) ? parsed : 50);
              setPage(1);
            }}
            className="input-base rounded-xl px-3 py-2 text-xs"
          >
            <option value="25">25 / page</option>
            <option value="50">50 / page</option>
            <option value="100">100 / page</option>
          </select>
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={loading || page <= 1}
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPage((current) => current + 1)}
            disabled={loading || !hasNextPage}
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </footer>
    </div>
  );
}
