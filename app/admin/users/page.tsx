"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";

type UserListRow = {
  id: string;
  email: string;
  plan: string | null;
  plan_display?: string | null;
  remaining_credits: number;
  created_at: string | null;
  last_activity_at: string | null;
  stripe_customer_id: string | null;
  status: string | null;
};

type UsersResponse = {
  page?: number;
  per_page?: number;
  include_e2e?: boolean;
  total_from_auth_api?: number | null;
  total_after_e2e_filter?: number | null;
  total_filtered?: number | null;
  rows?: UserListRow[];
  error?: string;
};

type Filters = {
  search: string;
  plan: string;
  status: string;
  includeE2E: boolean;
};

const INITIAL_FILTERS: Filters = {
  search: "",
  plan: "",
  status: "",
  includeE2E: false,
};

const formatDate = (value: string | null) => {
  if (!value) {
    return "-";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }
  return parsed.toLocaleString();
};

export default function AdminUsersPage() {
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<Filters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<UserListRow[]>([]);
  const [totalFromAuthApi, setTotalFromAuthApi] = useState<number | null>(null);
  const [totalAfterE2EFilter, setTotalAfterE2EFilter] = useState<number | null>(null);
  const [totalFiltered, setTotalFiltered] = useState<number | null>(null);

  const hasNextPage = useMemo(() => {
    if (typeof totalFiltered === "number") {
      return page * perPage < totalFiltered;
    }
    return rows.length >= perPage;
  }, [page, perPage, rows.length, totalFiltered]);

  const load = async () => {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams();
      if (appliedFilters.search.trim()) {
        params.set("search", appliedFilters.search.trim());
      }
      if (appliedFilters.plan.trim()) {
        params.set("plan", appliedFilters.plan.trim());
      }
      if (appliedFilters.status.trim()) {
        params.set("status", appliedFilters.status.trim());
      }
      params.set("include_e2e", appliedFilters.includeE2E ? "true" : "false");
      params.set("page", String(page));
      params.set("per_page", String(perPage));

      const response = await fetch(`/api/admin/users?${params.toString()}`);
      const payload = (await response.json().catch(() => ({}))) as UsersResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load users.");
      }

      setRows(Array.isArray(payload.rows) ? payload.rows : []);
      setTotalFromAuthApi(
        typeof payload.total_from_auth_api === "number" ? payload.total_from_auth_api : null
      );
      setTotalAfterE2EFilter(
        typeof payload.total_after_e2e_filter === "number" ? payload.total_after_e2e_filter : null
      );
      setTotalFiltered(
        typeof payload.total_filtered === "number" ? payload.total_filtered : null
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load users.");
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
    setAppliedFilters({
      search: filters.search.trim(),
      plan: filters.plan.trim(),
      status: filters.status.trim(),
      includeE2E: filters.includeE2E,
    });
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Users</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Users Management</h2>
        <p className="mt-1 text-sm text-slate-400">
          Search, filter, and inspect user accounts with credit and billing context.
        </p>
      </header>

      <form
        onSubmit={onSubmitFilters}
        className="grid gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 sm:grid-cols-2 xl:grid-cols-6"
      >
        <input
          value={filters.search}
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              search: event.target.value,
            }))
          }
          placeholder="Search by email or user id"
          className="input-base rounded-xl px-3 py-2 text-sm"
        />

        <select
          value={filters.plan}
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              plan: event.target.value,
            }))
          }
          className="input-base rounded-xl px-3 py-2 text-sm"
        >
          <option value="">All plans</option>
          <option value="discovery">Discovery</option>
          <option value="regular">Regular</option>
          <option value="power">Power</option>
          <option value="pro_plus">Pro Plus</option>
          <option value="free">Free / no plan</option>
        </select>

        <select
          value={filters.status}
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              status: event.target.value,
            }))
          }
          className="input-base rounded-xl px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending</option>
          <option value="banned">Banned</option>
          <option value="deleted">Deleted</option>
        </select>

        <select
          value={String(perPage)}
          onChange={(event) => {
            const value = Number.parseInt(event.target.value, 10);
            setPerPage(Number.isFinite(value) ? value : 20);
            setPage(1);
          }}
          className="input-base rounded-xl px-3 py-2 text-sm"
        >
          <option value="20">20 / page</option>
          <option value="50">50 / page</option>
          <option value="100">100 / page</option>
        </select>

        <label className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-950/60 px-3 py-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={filters.includeE2E}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                includeE2E: event.target.checked,
              }))
            }
            className="h-4 w-4 accent-emerald-400"
          />
          Include E2E users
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
              <th className="px-3 py-2">Email</th>
              <th className="px-3 py-2">Plan</th>
              <th className="px-3 py-2">Remaining Credits</th>
              <th className="px-3 py-2">Date Created</th>
              <th className="px-3 py-2">Last Activity</th>
              <th className="px-3 py-2">Stripe Customer ID</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-800/80">
                <td className="px-3 py-2 align-top">{row.email || "-"}</td>
                <td className="px-3 py-2 align-top">{row.plan_display ?? row.plan ?? "-"}</td>
                <td className="px-3 py-2 align-top">{row.remaining_credits}</td>
                <td className="px-3 py-2 align-top">{formatDate(row.created_at)}</td>
                <td className="px-3 py-2 align-top">{formatDate(row.last_activity_at)}</td>
                <td className="px-3 py-2 align-top">{row.stripe_customer_id ?? "-"}</td>
                <td className="px-3 py-2 align-top">
                  <span
                    className={`rounded-md border px-2 py-1 text-[10px] uppercase tracking-[0.1em] ${
                      row.status === "banned" || row.status === "deleted"
                        ? "border-red-300/40 bg-red-500/10 text-red-200"
                        : "border-emerald-300/35 bg-emerald-500/10 text-emerald-100"
                    }`}
                  >
                    {row.status ?? "pending"}
                  </span>
                </td>
                <td className="px-3 py-2 align-top">
                  <Link
                    href={`/admin/users/${row.id}`}
                    className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-2 py-1 text-[11px] font-medium text-slate-100 transition hover:border-emerald-300/35 hover:text-emerald-100"
                  >
                    Open
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-4 text-center text-slate-500">
                  {loading ? "Loading users..." : "No users found for the current filters."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <p className="text-xs text-slate-400">
          Page {page}
          {typeof totalAfterE2EFilter === "number"
            ? ` | users after E2E filter: ${totalAfterE2EFilter}`
            : ""}
          {typeof totalFiltered === "number" ? ` | filtered users: ${totalFiltered}` : ""}
          {typeof totalFromAuthApi === "number" ? ` | total users in auth: ${totalFromAuthApi}` : ""}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || loading}
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPage((current) => current + 1)}
            disabled={!hasNextPage || loading}
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </footer>
    </div>
  );
}
