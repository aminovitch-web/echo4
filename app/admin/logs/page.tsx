"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type StripeWebhookLog = {
  event_id: string;
  event_type: string | null;
  status: string | null;
  attempt_count: number | null;
  last_error: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type SystemEventLog = {
  id: number;
  event_type: string;
  severity: "info" | "warning" | "error";
  user_id: string | null;
  actor_user_id: string | null;
  route: string | null;
  payload: Record<string, unknown> | null;
  created_at: string | null;
};

type AdminActionLog = {
  id: string;
  admin_user_id: string;
  admin_email: string | null;
  admin_role: string;
  action_type: string;
  target_user_id: string | null;
  payload_before: Record<string, unknown> | null;
  payload_after: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string | null;
};

type LogSectionId = "stripe_webhooks" | "system_events" | "admin_actions";

type LogsCountsResponse = {
  counts?: Record<LogSectionId, number>;
  error?: string;
};

type LogsSectionResponse<T> = {
  section?: LogSectionId;
  rows?: T[];
  total?: number;
  page?: number;
  limit?: number;
  total_pages?: number;
  error?: string;
};

type SectionState<T> = {
  rows: T[];
  page: number;
  limit: number;
  total: number;
  loading: boolean;
  loaded: boolean;
  error: string;
};

const ROW_LIMIT_OPTIONS = [25, 50, 100, 200];

const createInitialSectionState = <T,>(): SectionState<T> => ({
  rows: [],
  page: 1,
  limit: 50,
  total: 0,
  loading: false,
  loaded: false,
  error: "",
});

const formatDate = (value: string | null) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString();
};

const prettyJson = (value: unknown) => JSON.stringify(value ?? {}, null, 2);

const getStripeStatusClasses = (status: string | null) => {
  const normalized = (status ?? "").toLowerCase();
  if (normalized === "processed") {
    return "border-emerald-300/40 bg-emerald-500/10 text-emerald-100";
  }
  if (normalized === "failed") {
    return "border-red-300/40 bg-red-500/10 text-red-100";
  }
  return "border-slate-700 bg-slate-900/70 text-slate-200";
};

export default function AdminLogsPage() {
  const [counts, setCounts] = useState<Record<LogSectionId, number>>({
    stripe_webhooks: 0,
    system_events: 0,
    admin_actions: 0,
  });
  const [countsLoading, setCountsLoading] = useState(false);
  const [countsError, setCountsError] = useState("");

  const [openSections, setOpenSections] = useState<Record<LogSectionId, boolean>>({
    stripe_webhooks: true,
    system_events: false,
    admin_actions: false,
  });

  const [stripeState, setStripeState] = useState<SectionState<StripeWebhookLog>>(
    createInitialSectionState<StripeWebhookLog>()
  );
  const [systemState, setSystemState] = useState<SectionState<SystemEventLog>>(
    createInitialSectionState<SystemEventLog>()
  );
  const [adminState, setAdminState] = useState<SectionState<AdminActionLog>>(
    createInitialSectionState<AdminActionLog>()
  );

  const fetchCounts = useCallback(async () => {
    setCountsLoading(true);
    setCountsError("");

    try {
      const response = await fetch("/api/admin/logs?mode=counts");
      const payload = (await response.json().catch(() => ({}))) as LogsCountsResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load log counts.");
      }

      const nextCounts = {
        stripe_webhooks: Number(payload.counts?.stripe_webhooks ?? 0),
        system_events: Number(payload.counts?.system_events ?? 0),
        admin_actions: Number(payload.counts?.admin_actions ?? 0),
      } satisfies Record<LogSectionId, number>;

      setCounts(nextCounts);
    } catch (error) {
      setCountsError(error instanceof Error ? error.message : "Failed to load log counts.");
    } finally {
      setCountsLoading(false);
    }
  }, []);

  const loadStripe = useCallback(
    async (nextPage = stripeState.page, nextLimit = stripeState.limit) => {
      setStripeState((current) => ({
        ...current,
        page: nextPage,
        limit: nextLimit,
        loading: true,
        error: "",
      }));

      try {
        const response = await fetch(
          `/api/admin/logs?section=stripe_webhooks&page=${nextPage}&limit=${nextLimit}`
        );
        const payload = (await response.json().catch(() => ({}))) as LogsSectionResponse<StripeWebhookLog>;
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load Stripe webhook logs.");
        }

        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        const total = typeof payload.total === "number" ? payload.total : rows.length;

        setStripeState((current) => ({
          ...current,
          rows,
          total,
          page: nextPage,
          limit: nextLimit,
          loading: false,
          loaded: true,
          error: "",
        }));
        setCounts((current) => ({
          ...current,
          stripe_webhooks: total,
        }));
      } catch (error) {
        setStripeState((current) => ({
          ...current,
          loading: false,
          loaded: true,
          error: error instanceof Error ? error.message : "Failed to load Stripe webhook logs.",
        }));
      }
    },
    [stripeState.limit, stripeState.page]
  );

  const loadSystem = useCallback(
    async (nextPage = systemState.page, nextLimit = systemState.limit) => {
      setSystemState((current) => ({
        ...current,
        page: nextPage,
        limit: nextLimit,
        loading: true,
        error: "",
      }));

      try {
        const response = await fetch(
          `/api/admin/logs?section=system_events&page=${nextPage}&limit=${nextLimit}`
        );
        const payload = (await response.json().catch(() => ({}))) as LogsSectionResponse<SystemEventLog>;
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load system events.");
        }

        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        const total = typeof payload.total === "number" ? payload.total : rows.length;

        setSystemState((current) => ({
          ...current,
          rows,
          total,
          page: nextPage,
          limit: nextLimit,
          loading: false,
          loaded: true,
          error: "",
        }));
        setCounts((current) => ({
          ...current,
          system_events: total,
        }));
      } catch (error) {
        setSystemState((current) => ({
          ...current,
          loading: false,
          loaded: true,
          error: error instanceof Error ? error.message : "Failed to load system events.",
        }));
      }
    },
    [systemState.limit, systemState.page]
  );

  const loadAdmin = useCallback(
    async (nextPage = adminState.page, nextLimit = adminState.limit) => {
      setAdminState((current) => ({
        ...current,
        page: nextPage,
        limit: nextLimit,
        loading: true,
        error: "",
      }));

      try {
        const response = await fetch(
          `/api/admin/logs?section=admin_actions&page=${nextPage}&limit=${nextLimit}`
        );
        const payload = (await response.json().catch(() => ({}))) as LogsSectionResponse<AdminActionLog>;
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load admin action logs.");
        }

        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        const total = typeof payload.total === "number" ? payload.total : rows.length;

        setAdminState((current) => ({
          ...current,
          rows,
          total,
          page: nextPage,
          limit: nextLimit,
          loading: false,
          loaded: true,
          error: "",
        }));
        setCounts((current) => ({
          ...current,
          admin_actions: total,
        }));
      } catch (error) {
        setAdminState((current) => ({
          ...current,
          loading: false,
          loaded: true,
          error: error instanceof Error ? error.message : "Failed to load admin action logs.",
        }));
      }
    },
    [adminState.limit, adminState.page]
  );

  useEffect(() => {
    void fetchCounts();
  }, [fetchCounts]);

  useEffect(() => {
    if (openSections.stripe_webhooks && !stripeState.loaded && !stripeState.loading) {
      void loadStripe();
    }
  }, [loadStripe, openSections.stripe_webhooks, stripeState.loaded, stripeState.loading]);

  useEffect(() => {
    if (openSections.system_events && !systemState.loaded && !systemState.loading) {
      void loadSystem();
    }
  }, [loadSystem, openSections.system_events, systemState.loaded, systemState.loading]);

  useEffect(() => {
    if (openSections.admin_actions && !adminState.loaded && !adminState.loading) {
      void loadAdmin();
    }
  }, [adminState.loaded, adminState.loading, loadAdmin, openSections.admin_actions]);

  const anyLoading = useMemo(
    () =>
      countsLoading || stripeState.loading || systemState.loading || adminState.loading,
    [adminState.loading, countsLoading, stripeState.loading, systemState.loading]
  );

  const onRefreshVisible = async () => {
    await fetchCounts();
    await Promise.all([
      openSections.stripe_webhooks ? loadStripe(stripeState.page, stripeState.limit) : Promise.resolve(),
      openSections.system_events ? loadSystem(systemState.page, systemState.limit) : Promise.resolve(),
      openSections.admin_actions ? loadAdmin(adminState.page, adminState.limit) : Promise.resolve(),
    ]);
  };

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Logs</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-100">Operational Logs</h2>
        <p className="mt-1 text-sm text-slate-400">
          Stripe webhooks, AI provider errors, account deletions and admin actions with expandable payloads.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <p className="text-xs text-slate-400">
          Independent sections with dedicated pagination and scroll containers.
        </p>
        <button
          type="button"
          onClick={() => {
            void onRefreshVisible();
          }}
          disabled={anyLoading}
          className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60"
        >
          {anyLoading ? "Refreshing..." : "Refresh visible sections"}
        </button>
      </div>

      {countsError ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {countsError}
        </div>
      ) : null}

      <section className="space-y-4">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
          <button
            type="button"
            onClick={() =>
              setOpenSections((current) => ({
                ...current,
                stripe_webhooks: !current.stripe_webhooks,
              }))
            }
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-emerald-300/35"
          >
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-slate-100">Stripe Webhook Logs</p>
              <span className="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-100">
                {countsLoading ? "..." : counts.stripe_webhooks.toLocaleString()}
              </span>
            </div>
            <span className={`text-xs text-slate-400 transition ${openSections.stripe_webhooks ? "rotate-180" : ""}`}>
              v
            </span>
          </button>

          {openSections.stripe_webhooks ? (
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/35 p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    Rows per page
                  </label>
                  <select
                    value={String(stripeState.limit)}
                    onChange={(event) => {
                      const parsed = Number.parseInt(event.target.value, 10);
                      if (!Number.isFinite(parsed)) return;
                      void loadStripe(1, parsed);
                    }}
                    className="input-base rounded-xl px-2 py-1.5 text-xs"
                  >
                    {ROW_LIMIT_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="text-xs text-slate-400">
                  Page {stripeState.page} · {stripeState.total.toLocaleString()} total
                </p>
              </div>

              {stripeState.error ? (
                <div className="mb-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
                  {stripeState.error}
                </div>
              ) : null}

              <div className="max-h-[440px] space-y-2 overflow-y-auto pr-1">
                {stripeState.rows.map((row) => (
                  <div key={row.event_id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-medium text-slate-100">{row.event_type ?? "stripe.event"}</p>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] ${getStripeStatusClasses(row.status)}`}
                        >
                          {row.status ?? "unknown"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">{formatDate(row.created_at)}</p>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Event: {row.event_id} · Attempts: {row.attempt_count ?? 1}
                    </p>
                    {row.last_error ? (
                      <p className="mt-1 text-[11px] text-red-200">Error: {row.last_error}</p>
                    ) : null}
                    <details className="mt-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2">
                      <summary className="cursor-pointer text-[11px] text-slate-300">Raw payload</summary>
                      <pre className="mt-2 overflow-x-auto text-[10px] text-slate-300">{prettyJson(row)}</pre>
                    </details>
                  </div>
                ))}

                {stripeState.rows.length === 0 ? (
                  <p className="py-2 text-xs text-slate-500">
                    {stripeState.loading ? "Loading Stripe webhook logs..." : "No Stripe webhook logs."}
                  </p>
                ) : null}
              </div>

              <footer className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => void loadStripe(Math.max(1, stripeState.page - 1), stripeState.limit)}
                  disabled={stripeState.loading || stripeState.page <= 1}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => void loadStripe(stripeState.page + 1, stripeState.limit)}
                  disabled={stripeState.loading || stripeState.page * stripeState.limit >= stripeState.total}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
                >
                  Next
                </button>
              </footer>
            </div>
          ) : null}
        </article>

        <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
          <button
            type="button"
            onClick={() =>
              setOpenSections((current) => ({
                ...current,
                system_events: !current.system_events,
              }))
            }
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-emerald-300/35"
          >
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-slate-100">System Events</p>
              <span className="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-100">
                {countsLoading ? "..." : counts.system_events.toLocaleString()}
              </span>
            </div>
            <span className={`text-xs text-slate-400 transition ${openSections.system_events ? "rotate-180" : ""}`}>
              v
            </span>
          </button>

          {openSections.system_events ? (
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/35 p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    Rows per page
                  </label>
                  <select
                    value={String(systemState.limit)}
                    onChange={(event) => {
                      const parsed = Number.parseInt(event.target.value, 10);
                      if (!Number.isFinite(parsed)) return;
                      void loadSystem(1, parsed);
                    }}
                    className="input-base rounded-xl px-2 py-1.5 text-xs"
                  >
                    {ROW_LIMIT_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="text-xs text-slate-400">
                  Page {systemState.page} · {systemState.total.toLocaleString()} total
                </p>
              </div>

              {systemState.error ? (
                <div className="mb-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
                  {systemState.error}
                </div>
              ) : null}

              <div className="max-h-[440px] space-y-2 overflow-y-auto pr-1">
                {systemState.rows.map((row) => (
                  <div key={row.id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-slate-100">
                        {row.event_type} - {row.severity}
                      </p>
                      <p className="text-[11px] text-slate-400">{formatDate(row.created_at)}</p>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      User: {row.user_id ?? "-"} · Actor: {row.actor_user_id ?? "-"} · Route: {row.route ?? "-"}
                    </p>
                    <details className="mt-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2">
                      <summary className="cursor-pointer text-[11px] text-slate-300">Raw payload</summary>
                      <pre className="mt-2 overflow-x-auto text-[10px] text-slate-300">{prettyJson(row.payload)}</pre>
                    </details>
                  </div>
                ))}

                {systemState.rows.length === 0 ? (
                  <p className="py-2 text-xs text-slate-500">
                    {systemState.loading ? "Loading system events..." : "No system events."}
                  </p>
                ) : null}
              </div>

              <footer className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => void loadSystem(Math.max(1, systemState.page - 1), systemState.limit)}
                  disabled={systemState.loading || systemState.page <= 1}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => void loadSystem(systemState.page + 1, systemState.limit)}
                  disabled={systemState.loading || systemState.page * systemState.limit >= systemState.total}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
                >
                  Next
                </button>
              </footer>
            </div>
          ) : null}
        </article>

        <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
          <button
            type="button"
            onClick={() =>
              setOpenSections((current) => ({
                ...current,
                admin_actions: !current.admin_actions,
              }))
            }
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-emerald-300/35"
          >
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-slate-100">Admin Action Logs</p>
              <span className="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-100">
                {countsLoading ? "..." : counts.admin_actions.toLocaleString()}
              </span>
            </div>
            <span className={`text-xs text-slate-400 transition ${openSections.admin_actions ? "rotate-180" : ""}`}>
              v
            </span>
          </button>

          {openSections.admin_actions ? (
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/35 p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    Rows per page
                  </label>
                  <select
                    value={String(adminState.limit)}
                    onChange={(event) => {
                      const parsed = Number.parseInt(event.target.value, 10);
                      if (!Number.isFinite(parsed)) return;
                      void loadAdmin(1, parsed);
                    }}
                    className="input-base rounded-xl px-2 py-1.5 text-xs"
                  >
                    {ROW_LIMIT_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="text-xs text-slate-400">
                  Page {adminState.page} · {adminState.total.toLocaleString()} total
                </p>
              </div>

              {adminState.error ? (
                <div className="mb-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
                  {adminState.error}
                </div>
              ) : null}

              <div className="max-h-[440px] space-y-2 overflow-y-auto pr-1">
                {adminState.rows.map((row) => (
                  <div key={row.id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-slate-100">
                        {row.action_type} - {row.admin_role}
                      </p>
                      <p className="text-[11px] text-slate-400">{formatDate(row.created_at)}</p>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Admin: {row.admin_email ?? row.admin_user_id} · Target: {row.target_user_id ?? "-"}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      IP: {row.ip_address ?? "-"} · UA: {row.user_agent ?? "-"}
                    </p>
                    <details className="mt-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2">
                      <summary className="cursor-pointer text-[11px] text-slate-300">Raw payload</summary>
                      <pre className="mt-2 overflow-x-auto text-[10px] text-slate-300">
                        {prettyJson({
                          payload_before: row.payload_before,
                          payload_after: row.payload_after,
                          metadata: row.metadata,
                        })}
                      </pre>
                    </details>
                  </div>
                ))}

                {adminState.rows.length === 0 ? (
                  <p className="py-2 text-xs text-slate-500">
                    {adminState.loading ? "Loading admin action logs..." : "No admin action logs."}
                  </p>
                ) : null}
              </div>

              <footer className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => void loadAdmin(Math.max(1, adminState.page - 1), adminState.limit)}
                  disabled={adminState.loading || adminState.page <= 1}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => void loadAdmin(adminState.page + 1, adminState.limit)}
                  disabled={adminState.loading || adminState.page * adminState.limit >= adminState.total}
                  className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-50"
                >
                  Next
                </button>
              </footer>
            </div>
          ) : null}
        </article>
      </section>
    </div>
  );
}
