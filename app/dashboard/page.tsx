"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const HISTORY_DAYS = 14;

type ConversationItem = {
  id: string;
  title: string;
  updatedAt: string;
};

type UsageHistoryEntry = {
  dateKey: string;
  dateLabel: string;
  messages: number;
  creditsUsed: number;
};

type UsageDailyRow = {
  usage_date: string;
  messages_sent: number | null;
  credits_used: number | null;
};

type UsageMonthlyRow = {
  usage_month: string;
  messages_sent: number | null;
  credits_used: number | null;
  credits_limit: number | null;
};

type SubscriptionPlanRow = {
  id: string | null;
  display_name: string | null;
  monthly_credits: number | null;
  price_cents: number | null;
  currency: string | null;
};

type SubscriptionRow = {
  plan_id: string;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  subscription_plans: SubscriptionPlanRow | SubscriptionPlanRow[] | null;
};

const formatDateTime = (value: string | null) => {
  if (!value) {
    return "-";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatConversationDate = (value: string | null) => {
  if (!value) {
    return "-";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatMoney = (priceCents: number | null, currency: string | null) => {
  if (typeof priceCents !== "number") {
    return "-";
  }

  const resolvedCurrency = currency?.toUpperCase() || "EUR";
  return `${(priceCents / 100).toFixed(2)} ${resolvedCurrency}`;
};

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const extractSubscriptionPlan = (
  relation: SubscriptionRow["subscription_plans"]
): SubscriptionPlanRow | null => {
  if (!relation) {
    return null;
  }

  if (Array.isArray(relation)) {
    return relation[0] ?? null;
  }

  return relation;
};

const createUsageHistory = (rows: UsageDailyRow[]) => {
  const map = new Map<string, UsageDailyRow>();

  for (const row of rows) {
    map.set(row.usage_date, row);
  }

  const entries: UsageHistoryEntry[] = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  for (let offset = HISTORY_DAYS - 1; offset >= 0; offset -= 1) {
    const day = new Date(today);
    day.setUTCDate(today.getUTCDate() - offset);

    const key = day.toISOString().slice(0, 10);
    const row = map.get(key);

    entries.push({
      dateKey: key,
      dateLabel: day.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      }),
      messages: toNumber(row?.messages_sent),
      creditsUsed: toNumber(row?.credits_used),
    });
  }

  return entries;
};

type UsageSummaryCardProps = {
  creditsRemaining: number;
  creditsUsedThisMonth: number;
  creditsLimit: number;
  messagesThisMonth: number;
  usagePercentage: number;
};

function UsageSummaryCard({
  creditsRemaining,
  creditsUsedThisMonth,
  creditsLimit,
  messagesThisMonth,
  usagePercentage,
}: UsageSummaryCardProps) {
  return (
    <article className="app-card rounded-3xl p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            Usage Summary
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-[var(--primary)]">
            Monthly Usage Overview
          </h2>
        </div>
        <span className="rounded-full border border-[var(--accent-soft)] bg-[var(--surface-soft)] px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--primary)]">
          {usagePercentage}% used
        </span>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
          <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
            Credits Remaining
          </p>
          <p className="mt-2 text-3xl font-semibold text-[var(--primary)]">
            {creditsRemaining}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
          <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
            Credits Used
          </p>
          <p className="mt-2 text-3xl font-semibold text-[var(--primary)]">
            {creditsUsedThisMonth}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
          <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
            Messages This Month
          </p>
          <p className="mt-2 text-3xl font-semibold text-[var(--primary)]">
            {messagesThisMonth}
          </p>
        </div>
      </div>

      <div className="mt-6">
        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span>Credit usage progress</span>
          <span>
            {creditsUsedThisMonth} / {creditsLimit}
          </span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--surface-soft)]">
          <div
            className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
            style={{ width: `${usagePercentage}%` }}
          />
        </div>
      </div>
    </article>
  );
}

type PlanCardProps = {
  planId: string | null;
  planName: string | null;
  planStatus: string | null;
  planMonthlyCredits: number;
  planPriceCents: number | null;
  planCurrency: string | null;
  periodStart: string | null;
  periodEnd: string | null;
};

function PlanCard({
  planId,
  planName,
  planStatus,
  planMonthlyCredits,
  planPriceCents,
  planCurrency,
  periodStart,
  periodEnd,
}: PlanCardProps) {
  return (
    <article className="app-card rounded-3xl p-6 sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
        Current Plan
      </p>

      <div className="mt-3 space-y-1">
        <h3 className="text-xl font-semibold text-[var(--primary)]">{planName || "-"}</h3>
        <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
          Plan ID: {planId || "-"}
        </p>
        <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
          Status: {planStatus || "-"}
        </p>
      </div>

      <div className="mt-4 space-y-1 text-sm text-[var(--muted)]">
        <p>
          Current period start: <span className="font-medium">{formatDateTime(periodStart)}</span>
        </p>
        <p>
          Current period end: <span className="font-medium">{formatDateTime(periodEnd)}</span>
        </p>
        <p>
          Monthly credits: <span className="font-medium">{planMonthlyCredits}</span>
        </p>
        <p>
          Price: <span className="font-medium">{formatMoney(planPriceCents, planCurrency)}</span>
        </p>
      </div>

      <Link
        href="/settings"
        className="btn-primary mt-6 inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium transition"
      >
        Manage Plan
      </Link>
    </article>
  );
}

type RecentConversationsProps = {
  conversations: ConversationItem[];
};

function RecentConversations({ conversations }: RecentConversationsProps) {
  return (
    <article className="app-card rounded-3xl p-6 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            Recent Conversations
          </p>
          <h3 className="mt-1 text-xl font-semibold text-[var(--primary)]">
            Continue Previous Chats
          </h3>
        </div>
        <Link
          href="/chat"
          className="text-sm font-medium text-[var(--primary)] underline-offset-2 hover:underline"
        >
          View all
        </Link>
      </div>

      <div className="mt-5 space-y-3">
        {conversations.length === 0 ? (
          <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--muted)]">
            No conversations found.
          </p>
        ) : (
          conversations.map((conversation) => (
            <Link
              key={conversation.id}
              href={`/chat?conversation_id=${conversation.id}`}
              className="block rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 transition hover:border-[var(--accent-soft)] hover:bg-[var(--surface-soft)]"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="truncate text-sm font-medium text-[var(--primary)]">
                  {conversation.title}
                </p>
                <p className="whitespace-nowrap text-xs text-[var(--muted)]">
                  {formatConversationDate(conversation.updatedAt)}
                </p>
              </div>
            </Link>
          ))
        )}
      </div>
    </article>
  );
}

type QuickActionsCardProps = {
  onCreateConversation: () => Promise<void>;
  creatingConversation: boolean;
};

function QuickActionsCard({
  onCreateConversation,
  creatingConversation,
}: QuickActionsCardProps) {
  return (
    <article className="app-card rounded-3xl p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
        Quick Actions
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
        <Link
          href="/chat"
          className="btn-primary inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium transition"
        >
          Open Chat
        </Link>
        <button
          type="button"
          onClick={() => {
            void onCreateConversation();
          }}
          disabled={creatingConversation}
          className="btn-secondary rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-70"
        >
          {creatingConversation ? "Creating..." : "New Conversation"}
        </button>
        <Link
          href="/#pricing"
          className="btn-secondary inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium transition"
        >
          Buy Credits
        </Link>
        <Link
          href="/settings"
          className="btn-secondary inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium transition"
        >
          View Settings
        </Link>
      </div>
    </article>
  );
}

type SessionCardProps = {
  email: string | null;
  onLogout: () => Promise<void>;
};

function SessionCard({ email, onLogout }: SessionCardProps) {
  return (
    <article className="app-card rounded-3xl p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
        Session & Account
      </p>
      <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
        <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">Signed in as</p>
        <p className="mt-1 break-all text-sm font-semibold text-[var(--primary)]">
          {email ?? "-"}
        </p>
      </div>

      <div className="mt-4 space-y-2">
        <Link
          href="/settings"
          className="btn-secondary inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-medium transition"
        >
          Account Settings
        </Link>
        <button
          type="button"
          onClick={() => {
            void onLogout();
          }}
          className="btn-primary w-full rounded-xl px-4 py-2.5 text-sm font-medium transition"
        >
          Logout
        </button>
      </div>
    </article>
  );
}

type UsageHistoryCardProps = {
  history: UsageHistoryEntry[];
};

function UsageHistoryCard({ history }: UsageHistoryCardProps) {
  return (
    <article className="app-card rounded-3xl p-6 sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
        Usage History
      </p>
      <h3 className="mt-1 text-xl font-semibold text-[var(--primary)]">Last 14 Days</h3>

      <div className="mt-4 overflow-x-auto">
        <table className="min-w-full border-separate border-spacing-y-2 text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
              <th className="px-3 py-1">Date</th>
              <th className="px-3 py-1 text-right">Messages</th>
              <th className="px-3 py-1 text-right">Credits Used</th>
            </tr>
          </thead>
          <tbody>
            {history.map((entry) => (
              <tr
                key={entry.dateKey}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)]"
              >
                <td className="rounded-l-xl px-3 py-2 text-[var(--foreground)]">
                  {entry.dateLabel}
                </td>
                <td className="px-3 py-2 text-right font-medium text-[var(--primary)]">
                  {entry.messages}
                </td>
                <td className="rounded-r-xl px-3 py-2 text-right font-medium text-[var(--primary)]">
                  {entry.creditsUsed}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [credits, setCredits] = useState(0);

  const [planId, setPlanId] = useState<string | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);
  const [planStatus, setPlanStatus] = useState<string | null>(null);
  const [planMonthlyCredits, setPlanMonthlyCredits] = useState(0);
  const [planPriceCents, setPlanPriceCents] = useState<number | null>(null);
  const [planCurrency, setPlanCurrency] = useState<string | null>(null);
  const [periodStart, setPeriodStart] = useState<string | null>(null);
  const [periodEnd, setPeriodEnd] = useState<string | null>(null);

  const [messagesThisMonth, setMessagesThisMonth] = useState(0);
  const [creditsUsedThisMonth, setCreditsUsedThisMonth] = useState(0);
  const [creditsLimit, setCreditsLimit] = useState(0);

  const [recentConversations, setRecentConversations] = useState<ConversationItem[]>([]);
  const [usageHistory, setUsageHistory] = useState<UsageHistoryEntry[]>(() =>
    createUsageHistory([])
  );
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let isMounted = true;

    const loadDashboard = async () => {
      setLoading(true);
      setErrorMessage("");

      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (!isMounted) {
        return;
      }

      if (sessionError) {
        setErrorMessage(sessionError.message);
        setLoading(false);
        return;
      }

      if (!session?.user) {
        router.replace("/login");
        return;
      }

      setUserId(session.user.id);
      setEmail(session.user.email ?? null);

      const currentMonthStart = new Date();
      currentMonthStart.setUTCDate(1);
      currentMonthStart.setUTCHours(0, 0, 0, 0);
      const currentMonthKey = currentMonthStart.toISOString().slice(0, 10);

      const historyStart = new Date();
      historyStart.setUTCDate(historyStart.getUTCDate() - (HISTORY_DAYS - 1));
      historyStart.setUTCHours(0, 0, 0, 0);
      const historyStartKey = historyStart.toISOString().slice(0, 10);

      const [profileResult, subscriptionResult, usageMonthlyResult, usageDailyResult, conversationsResult] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("credits")
            .eq("id", session.user.id)
            .maybeSingle(),
          supabase
            .from("user_subscriptions")
            .select(
              "plan_id, status, current_period_start, current_period_end, subscription_plans(id, display_name, monthly_credits, price_cents, currency)"
            )
            .eq("user_id", session.user.id)
            .in("status", ["trialing", "active", "past_due"])
            .order("current_period_end", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from("usage_monthly")
            .select("usage_month, messages_sent, credits_used, credits_limit")
            .eq("user_id", session.user.id)
            .eq("usage_month", currentMonthKey)
            .maybeSingle(),
          supabase
            .from("usage_daily")
            .select("usage_date, messages_sent, credits_used")
            .eq("user_id", session.user.id)
            .gte("usage_date", historyStartKey)
            .order("usage_date", { ascending: true }),
          supabase
            .from("conversations")
            .select("id, title, updated_at")
            .eq("user_id", session.user.id)
            .order("updated_at", { ascending: false })
            .limit(5),
        ]);

      if (!isMounted) {
        return;
      }

      const setFirstError = (message: string) => {
        setErrorMessage((current) => (current ? current : message));
      };

      if (profileResult.error) {
        setFirstError(profileResult.error.message);
        setCredits(0);
      } else {
        const profileRecord =
          (profileResult.data as Record<string, unknown> | null) ?? null;
        setCredits(toNumber(profileRecord?.credits));
      }

      if (subscriptionResult.error) {
        setFirstError(subscriptionResult.error.message);
        setPlanId(null);
        setPlanName(null);
        setPlanStatus(null);
        setPlanMonthlyCredits(0);
        setPlanPriceCents(null);
        setPlanCurrency(null);
        setPeriodStart(null);
        setPeriodEnd(null);
      } else {
        const subscription = (subscriptionResult.data as SubscriptionRow | null) ?? null;

        if (!subscription) {
          setPlanId(null);
          setPlanName(null);
          setPlanStatus(null);
          setPlanMonthlyCredits(0);
          setPlanPriceCents(null);
          setPlanCurrency(null);
          setPeriodStart(null);
          setPeriodEnd(null);
        } else {
          const plan = extractSubscriptionPlan(subscription.subscription_plans);

          setPlanId(subscription.plan_id || null);
          setPlanName(plan?.display_name ?? subscription.plan_id ?? null);
          setPlanStatus(subscription.status || null);
          setPlanMonthlyCredits(toNumber(plan?.monthly_credits));
          setPlanPriceCents(
            typeof plan?.price_cents === "number" ? plan.price_cents : null
          );
          setPlanCurrency(
            typeof plan?.currency === "string" ? plan.currency : null
          );
          setPeriodStart(subscription.current_period_start ?? null);
          setPeriodEnd(subscription.current_period_end ?? null);
        }
      }

      if (usageMonthlyResult.error) {
        setFirstError(usageMonthlyResult.error.message);
        setMessagesThisMonth(0);
        setCreditsUsedThisMonth(0);
        setCreditsLimit(0);
      } else {
        const usage = (usageMonthlyResult.data as UsageMonthlyRow | null) ?? null;
        setMessagesThisMonth(toNumber(usage?.messages_sent));
        setCreditsUsedThisMonth(toNumber(usage?.credits_used));
        setCreditsLimit(toNumber(usage?.credits_limit));
      }

      if (usageDailyResult.error) {
        setFirstError(usageDailyResult.error.message);
        setUsageHistory(createUsageHistory([]));
      } else {
        setUsageHistory(
          createUsageHistory((usageDailyResult.data as UsageDailyRow[] | null) ?? [])
        );
      }

      if (conversationsResult.error) {
        setFirstError(conversationsResult.error.message);
        setRecentConversations([]);
      } else {
        const rows =
          ((conversationsResult.data as Record<string, unknown>[] | null) ?? [])
            .map((row) => {
              const id = typeof row.id === "string" ? row.id : null;
              if (!id) {
                return null;
              }

              const updatedAt =
                typeof row.updated_at === "string" ? row.updated_at : "";

              return {
                id,
                title:
                  typeof row.title === "string" && row.title.trim().length > 0
                    ? row.title
                    : "Untitled conversation",
                updatedAt,
              } as ConversationItem;
            })
            .filter((item): item is ConversationItem => item !== null);

        setRecentConversations(rows);
      }

      setLoading(false);
    };

    void loadDashboard();

    return () => {
      isMounted = false;
    };
  }, [router]);

  const handleLogout = async () => {
    setErrorMessage("");

    const { error } = await supabase.auth.signOut();

    if (error) {
      setErrorMessage(error.message);
      return;
    }

    router.replace("/login");
  };

  const handleCreateConversation = async () => {
    if (!userId) {
      setErrorMessage("Unable to create conversation. Please log in again.");
      return;
    }

    setCreatingConversation(true);
    setErrorMessage("");

    const { data, error } = await supabase
      .from("conversations")
      .insert({
        user_id: userId,
        title: "New chat",
      })
      .select("id")
      .single();

    if (error || !data?.id) {
      setErrorMessage(error?.message || "Failed to create conversation.");
      setCreatingConversation(false);
      return;
    }

    router.push(`/chat?conversation_id=${data.id as string}`);
  };

  const usagePercentage = useMemo(() => {
    if (creditsLimit <= 0) {
      return 0;
    }

    return Math.min(
      100,
      Math.round((creditsUsedThisMonth / creditsLimit) * 100)
    );
  }, [creditsUsedThisMonth, creditsLimit]);

  if (loading) {
    return (
      <main className="app-shell flex items-center justify-center">
        <p className="text-sm text-[var(--muted)]">Checking session...</p>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <section className="mx-auto w-full max-w-7xl space-y-5">
        <article className="hero-panel relative overflow-hidden rounded-3xl p-8 sm:p-10">
          <div className="absolute inset-x-8 top-8 h-px neon-line opacity-80" />
          <div className="absolute bottom-10 right-8 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <h1 className="relative text-3xl font-semibold sm:text-4xl">Welcome back to ECHO4</h1>
          <p className="relative mt-3 text-base text-[#d8efe0]">
            Welcome back, {email ?? "there"}.
          </p>
          <p className="relative mt-2 text-sm text-[#d8efe0]/90">
            Monitor usage, manage your plan, and resume conversations instantly.
          </p>
        </article>

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <UsageSummaryCard
              creditsRemaining={credits}
              creditsUsedThisMonth={creditsUsedThisMonth}
              creditsLimit={creditsLimit}
              messagesThisMonth={messagesThisMonth}
              usagePercentage={usagePercentage}
            />
          </div>

          <div className="xl:col-span-4">
            <PlanCard
              planId={planId}
              planName={planName}
              planStatus={planStatus}
              planMonthlyCredits={planMonthlyCredits}
              planPriceCents={planPriceCents}
              planCurrency={planCurrency}
              periodStart={periodStart}
              periodEnd={periodEnd}
            />
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <RecentConversations conversations={recentConversations} />
          </div>

          <div className="space-y-4 xl:col-span-4">
            <QuickActionsCard
              onCreateConversation={handleCreateConversation}
              creatingConversation={creatingConversation}
            />
            <SessionCard email={email} onLogout={handleLogout} />
          </div>
        </div>

        <UsageHistoryCard history={usageHistory} />

        {errorMessage && (
          <p className="alert-error rounded-xl px-3 py-2 text-sm">{errorMessage}</p>
        )}
      </section>
    </main>
  );
}
