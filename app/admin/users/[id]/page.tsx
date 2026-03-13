"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";

type UserRecord = {
  id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
};

type SubscriptionRecord = {
  id: string;
  plan_id: string | null;
  status: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
};

type LedgerRecord = {
  id: number;
  operation: string | null;
  reason: string | null;
  credits_delta: number | null;
  balance_before: number | null;
  balance_after: number | null;
  stripe_event_id: string | null;
  created_at: string | null;
};

type TimelineRecord = {
  event_at: string | null;
  event_type: string | null;
  reference_id: string | null;
  payload: Record<string, unknown> | null;
};

type TotalsRecord = {
  credits_purchased: number;
  credits_consumed: number;
  revenue_generated_eur: number;
  message_count: number;
  token_usage_total: number;
  token_cost_total_usd: number;
};

type JourneyRecord = {
  last_seen_at: string | null;
  inactive_days: number | null;
  first_message_at: string | null;
  last_message_at: string | null;
  chat_messages_count: number;
  chat_conversations_count: number;
  arena_sessions_total: number;
  arena_sessions_completed: number;
  arena_multiplayer_total: number;
  arena_multiplayer_completed: number;
  arena_multiplayer_abandoned: number;
  arena_multiplayer_waiting: number;
  arena_multiplayer_active: number;
  arena_abandon_rate_percent: number;
  avg_queue_seconds: number;
  avg_match_duration_seconds: number;
  total_match_duration_seconds: number;
  avg_score_difference: number;
  game_modes_played: string[];
  last_game_at: string | null;
  top_topics: Array<{ topic: string; count: number }>;
};

type UserDetailResponse = {
  user?: UserRecord | null;
  profile?: Record<string, unknown> | null;
  preferences?: Record<string, unknown> | null;
  admin_state?: Record<string, unknown> | null;
  subscriptions?: SubscriptionRecord[];
  ledger?: LedgerRecord[];
  timeline?: TimelineRecord[];
  journey?: JourneyRecord;
  totals?: TotalsRecord;
  error?: string;
};

type FeedbackState = {
  type: "success" | "error";
  message: string;
};

const PLAN_OPTIONS = ["", "discovery", "regular", "power", "pro_plus"];

const formatDate = (value: string | null | undefined) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString();
};

const formatJson = (value: unknown) => JSON.stringify(value ?? {}, null, 2);

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
};

const readBool = (record: Record<string, unknown> | null, key: string, fallback: boolean) => {
  const value = record?.[key];
  return typeof value === "boolean" ? value : fallback;
};

const readIntOrEmpty = (record: Record<string, unknown> | null, key: string) => {
  const value = record?.[key];
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.floor(value));
  return "";
};

const readStringOrEmpty = (record: Record<string, unknown> | null, key: string) => {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
};

const toLocalDatetimeInput = (value: string | null | undefined) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
};

const toIsoOrNull = (value: string) => {
  if (!value.trim()) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
};

export default function AdminUserDetailPage() {
  const params = useParams();
  const userId = useMemo(() => {
    const candidate = params?.id;
    if (typeof candidate === "string") return candidate;
    if (Array.isArray(candidate) && candidate.length > 0) return candidate[0] ?? "";
    return "";
  }, [params]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [data, setData] = useState<UserDetailResponse>({});
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [addAmount, setAddAmount] = useState("100");
  const [addReason, setAddReason] = useState("");
  const [removeAmount, setRemoveAmount] = useState("100");
  const [removeReason, setRemoveReason] = useState("");

  const [creditsLocked, setCreditsLocked] = useState(false);
  const [dailyCap, setDailyCap] = useState("");
  const [manualLimit, setManualLimit] = useState("");
  const [lockReason, setLockReason] = useState("");

  const [planOverride, setPlanOverride] = useState("");
  const [overrideExpiry, setOverrideExpiry] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [securityReason, setSecurityReason] = useState("");

  const applyProfileControls = (profile: Record<string, unknown> | null | undefined) => {
    const record = asRecord(profile);
    setCreditsLocked(readBool(record, "credits_locked", false));
    setDailyCap(readIntOrEmpty(record, "daily_credit_cap"));
    setManualLimit(readIntOrEmpty(record, "manual_override_limit"));
    setPlanOverride(readStringOrEmpty(record, "user_plan_override"));
    setOverrideExpiry(toLocalDatetimeInput(readStringOrEmpty(record, "override_expires_at")));
  };

  const load = async () => {
    if (!userId) {
      setError("User id is missing.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`);
      const payload = (await response.json().catch(() => ({}))) as UserDetailResponse;
      if (!response.ok) throw new Error(payload.error || "Failed to load user detail.");
      setData(payload);
      applyProfileControls(payload.profile ?? null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load user detail.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const runAction = async (payload: Record<string, unknown>, successMessage: string) => {
    if (!userId) return;
    const action = typeof payload.action === "string" ? payload.action : "action";
    setActionLoading(action);
    setFeedback(null);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Admin action failed.");
      setFeedback({ type: "success", message: successMessage });
      await load();
    } catch (actionError) {
      setFeedback({
        type: "error",
        message: actionError instanceof Error ? actionError.message : "Action failed.",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const confirmAndRun = (message: string, payload: Record<string, unknown>, success: string) => {
    if (!window.confirm(message)) return;
    void runAction(payload, success);
  };

  const onAddCredits = (event: FormEvent) => {
    event.preventDefault();
    const amount = Number.parseInt(addAmount, 10);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: "error", message: "Add credits amount must be a positive number." });
      return;
    }
    void runAction(
      { action: "add_credits", amount, reason: addReason.trim() || undefined },
      `Added ${amount} credits successfully.`
    );
  };

  const onRemoveCredits = (event: FormEvent) => {
    event.preventDefault();
    const amount = Number.parseInt(removeAmount, 10);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: "error", message: "Remove credits amount must be a positive number." });
      return;
    }
    void runAction(
      { action: "remove_credits", amount, reason: removeReason.trim() || undefined },
      `Removed up to ${amount} credits successfully.`
    );
  };

  const onSaveCreditControls = (event: FormEvent) => {
    event.preventDefault();

    const parsedDailyCap = dailyCap.trim() ? Number.parseInt(dailyCap, 10) : null;
    if (dailyCap.trim() && (!Number.isFinite(parsedDailyCap) || (parsedDailyCap ?? -1) < 0)) {
      setFeedback({ type: "error", message: "Daily cap must be integer >= 0 or empty." });
      return;
    }

    const parsedManualLimit = manualLimit.trim() ? Number.parseInt(manualLimit, 10) : null;
    if (
      manualLimit.trim() &&
      (!Number.isFinite(parsedManualLimit) || (parsedManualLimit ?? -1) < 0)
    ) {
      setFeedback({ type: "error", message: "Manual override limit must be integer >= 0 or empty." });
      return;
    }

    void runAction(
      {
        action: "update_credit_lock",
        credits_locked: creditsLocked,
        daily_credit_cap: parsedDailyCap,
        manual_override_limit: parsedManualLimit,
        reason: lockReason.trim() || undefined,
      },
      "Credit controls updated."
    );
  };

  const onSavePlanOverride = (event: FormEvent) => {
    event.preventDefault();
    const normalizedPlan = planOverride.trim();
    const expiryIso = toIsoOrNull(overrideExpiry);

    if (normalizedPlan && !expiryIso) {
      setFeedback({
        type: "error",
        message: "Override expiry date is required when a plan override is set.",
      });
      return;
    }

    void runAction(
      {
        action: "set_plan_override",
        plan_id: normalizedPlan || null,
        override_expires_at: normalizedPlan ? expiryIso : null,
        reason: overrideReason.trim() || undefined,
      },
      normalizedPlan ? "Plan override applied." : "Plan override cleared."
    );
  };

  const subscriptions = data.subscriptions ?? [];
  const ledgerRows = data.ledger ?? [];
  const timelineRows = data.timeline ?? [];
  const totals = data.totals;
  const journey = data.journey;
  const stripeCustomerId = subscriptions[0]?.stripe_customer_id ?? null;

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-emerald-300/25 bg-slate-900/65 p-4 shadow-[0_0_36px_rgba(16,185,129,0.12)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-100/85">Users</p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold text-slate-100">User Detail</h2>
          <Link
            href="/admin/users"
            className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-300/35 hover:text-emerald-100"
          >
            Back to users
          </Link>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Full profile, timeline, billing context and secured admin operations.
        </p>
      </header>

      {error ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">{error}</div>
      ) : null}

      {feedback ? (
        <div
          className={`rounded-xl px-3 py-2 text-sm ${
            feedback.type === "error"
              ? "border border-red-400/30 bg-red-500/10 text-red-100"
              : "border border-emerald-300/35 bg-emerald-500/10 text-emerald-100"
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Identity</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">User ID</p>
              <p className="mt-1 break-all text-xs text-slate-200">{data.user?.id ?? "-"}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Email</p>
              <p className="mt-1 break-all text-xs text-slate-200">{data.user?.email ?? "-"}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Created</p>
              <p className="mt-1 text-xs text-slate-200">{formatDate(data.user?.created_at)}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Last Sign-In</p>
              <p className="mt-1 text-xs text-slate-200">{formatDate(data.user?.last_sign_in_at)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Stripe</p>
          <p className="mt-2 break-all text-xs text-slate-200">Customer: {stripeCustomerId ?? "-"}</p>
          {stripeCustomerId ? (
            <a
              href={`https://dashboard.stripe.com/customers/${stripeCustomerId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25"
            >
              Open Stripe customer
            </a>
          ) : null}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Credits Purchased</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">{totals?.credits_purchased ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Credits Consumed</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">{totals?.credits_consumed ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Revenue Generated</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">EUR {(totals?.revenue_generated_eur ?? 0).toFixed(2)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Token Usage</p>
          <p className="mt-2 text-xl font-semibold text-slate-100">{totals?.token_usage_total ?? 0}</p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-sm font-medium text-slate-100">User journey metrics</p>
        <p className="mt-1 text-xs text-slate-400">
          Complete activity path per user across chat, arena sessions and multiplayer outcomes.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Last seen</p>
            <p className="mt-1 text-xs text-slate-200">{formatDate(journey?.last_seen_at)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Inactive days</p>
            <p className="mt-1 text-xs text-slate-200">{journey?.inactive_days ?? "-"}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">First chat message</p>
            <p className="mt-1 text-xs text-slate-200">{formatDate(journey?.first_message_at)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Last chat message</p>
            <p className="mt-1 text-xs text-slate-200">{formatDate(journey?.last_message_at)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Chat messages</p>
            <p className="mt-1 text-xs text-slate-200">{journey?.chat_messages_count ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Chat conversations</p>
            <p className="mt-1 text-xs text-slate-200">{journey?.chat_conversations_count ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Arena sessions</p>
            <p className="mt-1 text-xs text-slate-200">
              {journey?.arena_sessions_total ?? 0} total / {journey?.arena_sessions_completed ?? 0} completed
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Last game</p>
            <p className="mt-1 text-xs text-slate-200">{formatDate(journey?.last_game_at)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Multiplayer matches</p>
            <p className="mt-1 text-xs text-slate-200">
              {journey?.arena_multiplayer_total ?? 0} total / {journey?.arena_multiplayer_completed ?? 0} completed
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Abandoned matches</p>
            <p className="mt-1 text-xs text-slate-200">
              {journey?.arena_multiplayer_abandoned ?? 0} ({journey?.arena_abandon_rate_percent ?? 0}%)
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Queue and match duration</p>
            <p className="mt-1 text-xs text-slate-200">
              Queue avg {journey?.avg_queue_seconds ?? 0}s / Match avg {journey?.avg_match_duration_seconds ?? 0}s
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Total arena time</p>
            <p className="mt-1 text-xs text-slate-200">{journey?.total_match_duration_seconds ?? 0}s</p>
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Game modes played</p>
            <p className="mt-1 text-xs text-slate-200">
              {(journey?.game_modes_played ?? []).length > 0
                ? (journey?.game_modes_played ?? []).join(", ")
                : "-"}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Top topics played</p>
            <p className="mt-1 text-xs text-slate-200">
              {(journey?.top_topics ?? []).length > 0
                ? (journey?.top_topics ?? [])
                    .map((row) => `${row.topic} (${row.count})`)
                    .join(", ")
                : "-"}
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Credit adjustments</p>
            <form onSubmit={onAddCredits} className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-xs font-medium text-slate-200">Add credits</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="number" min={1} step={1} value={addAmount} onChange={(event) => setAddAmount(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" placeholder="Amount" />
                <input value={addReason} onChange={(event) => setAddReason(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" placeholder="Reason (optional)" />
              </div>
              <button type="submit" disabled={actionLoading === "add_credits"} className="mt-2 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60">
                {actionLoading === "add_credits" ? "Applying..." : "Add credits"}
              </button>
            </form>

            <form onSubmit={onRemoveCredits} className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-xs font-medium text-slate-200">Remove credits</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="number" min={1} step={1} value={removeAmount} onChange={(event) => setRemoveAmount(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" placeholder="Amount" />
                <input value={removeReason} onChange={(event) => setRemoveReason(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" placeholder="Reason (optional)" />
              </div>
              <button type="submit" disabled={actionLoading === "remove_credits"} className="mt-2 rounded-xl border border-amber-300/45 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-60">
                {actionLoading === "remove_credits" ? "Applying..." : "Remove credits"}
              </button>
            </form>
          </div>

          <form onSubmit={onSaveCreditControls} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Credit lock and limits</p>
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-200">
              <input type="checkbox" checked={creditsLocked} onChange={(event) => setCreditsLocked(event.target.checked)} />
              Lock credits for this user
            </label>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <input type="number" min={0} step={1} value={dailyCap} onChange={(event) => setDailyCap(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" placeholder="Daily cap (empty = none)" />
              <input type="number" min={0} step={1} value={manualLimit} onChange={(event) => setManualLimit(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" placeholder="Manual override limit" />
            </div>
            <input value={lockReason} onChange={(event) => setLockReason(event.target.value)} className="input-base mt-2 w-full rounded-xl px-3 py-2 text-sm" placeholder="Audit reason (optional)" />
            <button type="submit" disabled={actionLoading === "update_credit_lock"} className="mt-3 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60">
              {actionLoading === "update_credit_lock" ? "Saving..." : "Save credit controls"}
            </button>
          </form>

          <form onSubmit={onSavePlanOverride} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Temporary plan override</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <select value={planOverride} onChange={(event) => setPlanOverride(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm">
                {PLAN_OPTIONS.map((plan) => (
                  <option key={plan || "none"} value={plan}>{plan || "No override"}</option>
                ))}
              </select>
              <input type="datetime-local" value={overrideExpiry} onChange={(event) => setOverrideExpiry(event.target.value)} className="input-base rounded-xl px-3 py-2 text-sm" />
            </div>
            <input value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} className="input-base mt-2 w-full rounded-xl px-3 py-2 text-sm" placeholder="Audit reason (optional)" />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="submit" disabled={actionLoading === "set_plan_override"} className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60">{actionLoading === "set_plan_override" ? "Saving..." : "Save override"}</button>
              <button type="button" disabled={actionLoading === "set_plan_override"} onClick={() => { setPlanOverride(""); setOverrideExpiry(""); void runAction({ action: "set_plan_override", plan_id: null, override_expires_at: null, reason: overrideReason.trim() || undefined }, "Plan override cleared."); }} className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60">Clear override</button>
            </div>
          </form>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Security and session controls</p>
            <input value={securityReason} onChange={(event) => setSecurityReason(event.target.value)} className="input-base mt-3 w-full rounded-xl px-3 py-2 text-sm" placeholder="Audit reason (optional)" />
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => confirmAndRun("Force logout all sessions for this user?", { action: "force_logout_all_sessions", reason: securityReason.trim() || undefined }, "All sessions invalidated.")} disabled={actionLoading === "force_logout_all_sessions"} className="rounded-xl border border-amber-300/45 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-60">Force logout all sessions</button>
              <button type="button" onClick={() => confirmAndRun("Invalidate all refresh tokens for this user?", { action: "invalidate_refresh_tokens", reason: securityReason.trim() || undefined }, "Refresh tokens invalidated.")} disabled={actionLoading === "invalidate_refresh_tokens"} className="rounded-xl border border-amber-300/45 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-60">Invalidate refresh tokens</button>
              <button type="button" onClick={() => confirmAndRun("Trigger password reset email for this user?", { action: "trigger_password_reset", reason: securityReason.trim() || undefined }, "Password reset email triggered.")} disabled={actionLoading === "trigger_password_reset"} className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60">Trigger password reset email</button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Administrative status controls</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => confirmAndRun("Suspend this user?", { action: "suspend_user" }, "User suspended.")} disabled={actionLoading === "suspend_user"} className="rounded-xl border border-amber-300/45 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-60">Suspend or ban user</button>
              <button type="button" onClick={() => confirmAndRun("Soft delete this user in admin state?", { action: "soft_delete_user" }, "User soft-deleted.")} disabled={actionLoading === "soft_delete_user"} className="rounded-xl border border-red-300/45 bg-red-500/15 px-3 py-2 text-xs font-medium text-red-100 transition hover:bg-red-500/25 disabled:opacity-60">Soft delete user</button>
              <button type="button" onClick={() => confirmAndRun("Force balance recalculation for this user?", { action: "force_balance_recalculation" }, "Balance recalculated.")} disabled={actionLoading === "force_balance_recalculation"} className="rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-emerald-300/35 hover:text-emerald-100 disabled:opacity-60">Force balance recalculation</button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-sm font-medium text-slate-100">Usage summary</p>
            <p className="mt-1 text-xs text-slate-400">Messages: {totals?.message_count ?? 0} | Token cost: USD {(totals?.token_cost_total_usd ?? 0).toFixed(6)}</p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-sm font-medium text-slate-100">User activity timeline</p>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-left text-xs text-slate-300">
            <thead className="border-b border-slate-800 text-[11px] uppercase tracking-[0.12em] text-slate-500">
              <tr><th className="px-2 py-2">Timestamp</th><th className="px-2 py-2">Event</th><th className="px-2 py-2">Reference</th><th className="px-2 py-2">Payload</th></tr>
            </thead>
            <tbody>
              {timelineRows.map((row, index) => (
                <tr key={`${row.event_type ?? "event"}-${row.reference_id ?? "ref"}-${index}`} className="border-b border-slate-800/80 align-top">
                  <td className="px-2 py-2">{formatDate(row.event_at)}</td>
                  <td className="px-2 py-2">{row.event_type ?? "-"}</td>
                  <td className="px-2 py-2 break-all">{row.reference_id ?? "-"}</td>
                  <td className="px-2 py-2"><details className="rounded-lg border border-slate-800 bg-slate-950/70 p-2"><summary className="cursor-pointer text-[11px] text-slate-300">View JSON</summary><pre className="mt-2 max-w-[480px] overflow-x-auto text-[10px] text-slate-300">{formatJson(row.payload)}</pre></details></td>
                </tr>
              ))}
              {timelineRows.length === 0 ? (
                <tr><td colSpan={4} className="px-2 py-3 text-center text-slate-500">{loading ? "Loading timeline..." : "No timeline entries found."}</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Subscriptions</p>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-xs text-slate-300">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-[0.12em] text-slate-500"><tr><th className="px-2 py-2">Plan</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Current Period</th></tr></thead>
              <tbody>
                {subscriptions.map((s) => (
                  <tr key={s.id} className="border-b border-slate-800/80"><td className="px-2 py-2">{s.plan_id ?? "-"}</td><td className="px-2 py-2">{s.status ?? "-"}</td><td className="px-2 py-2">{formatDate(s.current_period_start)}{" -> "}{formatDate(s.current_period_end)}</td></tr>
                ))}
                {subscriptions.length === 0 ? <tr><td colSpan={3} className="px-2 py-3 text-center text-slate-500">No subscriptions found.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-sm font-medium text-slate-100">Ledger entries (latest 200)</p>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-xs text-slate-300">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-[0.12em] text-slate-500"><tr><th className="px-2 py-2">Type</th><th className="px-2 py-2">Amount</th><th className="px-2 py-2">Before</th><th className="px-2 py-2">After</th><th className="px-2 py-2">Timestamp</th></tr></thead>
              <tbody>
                {ledgerRows.map((row) => (
                  <tr key={row.id} className="border-b border-slate-800/80"><td className="px-2 py-2">{row.operation ?? row.reason ?? "-"}</td><td className="px-2 py-2">{(row.credits_delta ?? 0) > 0 ? "+" : ""}{row.credits_delta ?? 0}</td><td className="px-2 py-2">{row.balance_before ?? "-"}</td><td className="px-2 py-2">{row.balance_after ?? "-"}</td><td className="px-2 py-2">{formatDate(row.created_at)}</td></tr>
                ))}
                {ledgerRows.length === 0 ? <tr><td colSpan={5} className="px-2 py-3 text-center text-slate-500">{loading ? "Loading user ledger..." : "No ledger entries found."}</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-3">
        <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Raw profile snapshot</summary><pre className="mt-2 overflow-x-auto text-[11px] text-slate-300">{formatJson(data.profile)}</pre></details>
        <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Raw preferences snapshot</summary><pre className="mt-2 overflow-x-auto text-[11px] text-slate-300">{formatJson(data.preferences)}</pre></details>
        <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"><summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Raw admin state</summary><pre className="mt-2 overflow-x-auto text-[11px] text-slate-300">{formatJson(data.admin_state)}</pre></details>
      </section>
    </div>
  );
}
