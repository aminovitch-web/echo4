"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const TIMEZONE_OPTIONS = [
  "UTC",
  "Europe/Paris",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Tokyo",
];

const LANGUAGE_OPTIONS = ["English", "French", "Spanish", "German", "Arabic"];

type ResponseStyle = "concise" | "balanced" | "detailed";
type ConfirmAction = "delete_conversations" | "delete_account" | null;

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
  plan_id: string | null;
  status: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  subscription_plans: SubscriptionPlanRow | SubscriptionPlanRow[] | null;
};

type ConversationExportRow = {
  id: string;
  title: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type MessageExportRow = {
  id: string;
  conversation_id: string;
  role: string;
  content: string | null;
  created_at: string | null;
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

const formatDate = (value: string | null) => {
  if (!value) {
    return "-";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return parsed.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const formatMoney = (priceCents: number | null, currency: string | null) => {
  if (typeof priceCents !== "number") {
    return "-";
  }

  const resolvedCurrency = currency?.toUpperCase() || "EUR";
  return `${(priceCents / 100).toFixed(2)} ${resolvedCurrency}`;
};

type ToggleFieldProps = {
  label: string;
  description: string;
  enabled: boolean;
  onChange: (value: boolean) => void;
};

function ToggleField({ label, description, enabled, onChange }: ToggleFieldProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!enabled)}
      className="flex w-full items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-left transition hover:border-[var(--accent-soft)]"
    >
      <span>
        <span className="block text-sm font-medium text-[var(--primary)]">{label}</span>
        <span className="mt-0.5 block text-xs text-[var(--muted)]">{description}</span>
      </span>
      <span
        className={`relative h-6 w-11 rounded-full transition ${
          enabled ? "bg-[var(--primary)]" : "bg-[#c9c0ad]"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
            enabled ? "left-[1.35rem]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

type ConfirmModalProps = {
  action: ConfirmAction;
  confirmText: string;
  setConfirmText: (value: string) => void;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  processing: boolean;
};

function ConfirmModal({
  action,
  confirmText,
  setConfirmText,
  onClose,
  onConfirm,
  processing,
}: ConfirmModalProps) {
  if (!action) {
    return null;
  }

  const isAccountDelete = action === "delete_account";
  const title = isAccountDelete ? "Delete account" : "Delete all conversations";
  const description = isAccountDelete
    ? "This will clear your chat data and sign you out. Type DELETE to continue."
    : "This will permanently remove all conversations and messages. Type DELETE to continue.";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--danger-border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)]">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--danger-text)]">
          Warning
        </p>
        <h3 className="mt-2 text-xl font-semibold text-[var(--primary)]">{title}</h3>
        <p className="mt-2 text-sm text-[var(--muted)]">{description}</p>

        <input
          type="text"
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          placeholder="Type DELETE"
          className="input-base mt-4 w-full rounded-xl px-3 py-2 text-sm"
        />

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void onConfirm();
            }}
            disabled={processing || confirmText !== "DELETE"}
            className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-sm font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {processing ? "Processing..." : "Confirm Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [currentEmail, setCurrentEmail] = useState<string | null>(null);

  const [pendingEmail, setPendingEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  );

  const [planId, setPlanId] = useState<string | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);
  const [planStatus, setPlanStatus] = useState<string | null>(null);
  const [planMonthlyCredits, setPlanMonthlyCredits] = useState(0);
  const [planPriceCents, setPlanPriceCents] = useState<number | null>(null);
  const [planCurrency, setPlanCurrency] = useState<string | null>(null);
  const [currentPeriodStart, setCurrentPeriodStart] = useState<string | null>(null);
  const [currentPeriodEnd, setCurrentPeriodEnd] = useState<string | null>(null);

  const [creditsRemaining, setCreditsRemaining] = useState(0);
  const [messagesThisMonth, setMessagesThisMonth] = useState(0);
  const [creditsUsedThisMonth, setCreditsUsedThisMonth] = useState(0);
  const [creditsLimit, setCreditsLimit] = useState(0);
  const [averageMonthlyUsage, setAverageMonthlyUsage] = useState(0);

  const [contextMemory, setContextMemory] = useState(true);
  const [autoTitleGeneration, setAutoTitleGeneration] = useState(true);
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>("balanced");
  const [defaultLanguage, setDefaultLanguage] = useState("English");

  const [accountStatus, setAccountStatus] = useState("");
  const [preferencesStatus, setPreferencesStatus] = useState("");
  const [privacyStatus, setPrivacyStatus] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [savingAccount, setSavingAccount] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [processingDelete, setProcessingDelete] = useState(false);

  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [confirmText, setConfirmText] = useState("");

  const nextRenewalDate = useMemo(
    () => formatDate(currentPeriodEnd),
    [currentPeriodEnd]
  );
  const resetDate = useMemo(() => formatDate(currentPeriodEnd), [currentPeriodEnd]);

  const usagePercentage = useMemo(() => {
    if (creditsLimit <= 0) {
      return 0;
    }

    return Math.min(100, Math.round((creditsUsedThisMonth / creditsLimit) * 100));
  }, [creditsUsedThisMonth, creditsLimit]);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");

    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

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
    setCurrentEmail(session.user.email ?? null);
    setPendingEmail(session.user.email ?? "");

    const now = new Date();
    const currentMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );
    const usageHistoryStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)
    );

    const currentMonthKey = currentMonthStart.toISOString().slice(0, 10);
    const usageHistoryStartKey = usageHistoryStart.toISOString().slice(0, 10);

    const [profileResult, subscriptionResult, monthlyUsageResult, usageHistoryResult, creditPurchasesResult] =
      await Promise.all([
        supabase
          .from("profiles")
          .select(
            "credits, timezone, context_memory, auto_title_generation, response_style, default_language"
          )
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
          .from("usage_monthly")
          .select("usage_month, messages_sent")
          .eq("user_id", session.user.id)
          .gte("usage_month", usageHistoryStartKey)
          .order("usage_month", { ascending: false })
          .limit(3),
        supabase
          .from("user_credit_purchases")
          .select("credits_remaining, expires_at")
          .eq("user_id", session.user.id)
          .gt("credits_remaining", 0),
      ]);

    if (profileResult.error) {
      setErrorMessage(profileResult.error.message);
    } else {
      const profile = (profileResult.data as Record<string, unknown> | null) ?? null;
      const baseCredits = typeof profile?.credits === "number" ? profile.credits : 0;
      let purchasedCredits = 0;
      if (creditPurchasesResult.error) {
        setErrorMessage((current) => current || creditPurchasesResult.error.message);
      } else {
        purchasedCredits = (
          (creditPurchasesResult.data as Array<{
            credits_remaining: number | null;
            expires_at: string | null;
          }> | null) ?? []
        ).reduce((sum, row) => {
          const remaining =
            typeof row.credits_remaining === "number" && row.credits_remaining > 0
              ? row.credits_remaining
              : 0;
          if (remaining <= 0) {
            return sum;
          }

          const expiresAtMs =
            typeof row.expires_at === "string" ? Date.parse(row.expires_at) : Number.NaN;
          if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
            return sum;
          }

          return sum + remaining;
        }, 0);
      }

      setCreditsRemaining(baseCredits + purchasedCredits);

      const timezoneValue =
        typeof profile?.timezone === "string" && profile.timezone.trim().length > 0
          ? profile.timezone
          : Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      setTimezone(timezoneValue);

      setContextMemory(
        typeof profile?.context_memory === "boolean" ? profile.context_memory : true
      );
      setAutoTitleGeneration(
        typeof profile?.auto_title_generation === "boolean"
          ? profile.auto_title_generation
          : true
      );

      const styleValue = profile?.response_style;
      if (
        styleValue === "concise" ||
        styleValue === "balanced" ||
        styleValue === "detailed"
      ) {
        setResponseStyle(styleValue);
      } else {
        setResponseStyle("balanced");
      }

      setDefaultLanguage(
        typeof profile?.default_language === "string" &&
          profile.default_language.trim().length > 0
          ? profile.default_language
          : "English"
      );
    }

    if (subscriptionResult.error) {
      setErrorMessage((current) => current || subscriptionResult.error.message);
      setPlanId(null);
      setPlanName(null);
      setPlanStatus(null);
      setPlanMonthlyCredits(0);
      setPlanPriceCents(null);
      setPlanCurrency(null);
      setCurrentPeriodStart(null);
      setCurrentPeriodEnd(null);
    } else {
      const subscription = (subscriptionResult.data as SubscriptionRow | null) ?? null;

      if (!subscription) {
        setPlanId(null);
        setPlanName(null);
        setPlanStatus(null);
        setPlanMonthlyCredits(0);
        setPlanPriceCents(null);
        setPlanCurrency(null);
        setCurrentPeriodStart(null);
        setCurrentPeriodEnd(null);
      } else {
        const plan = extractSubscriptionPlan(subscription.subscription_plans);
        setPlanId(subscription.plan_id ?? null);
        setPlanName(plan?.display_name ?? subscription.plan_id ?? null);
        setPlanStatus(subscription.status ?? null);
        setPlanMonthlyCredits(toNumber(plan?.monthly_credits));
        setPlanPriceCents(
          typeof plan?.price_cents === "number" ? plan.price_cents : null
        );
        setPlanCurrency(typeof plan?.currency === "string" ? plan.currency : null);
        setCurrentPeriodStart(subscription.current_period_start ?? null);
        setCurrentPeriodEnd(subscription.current_period_end ?? null);
      }
    }

    if (monthlyUsageResult.error) {
      setErrorMessage((current) => current || monthlyUsageResult.error.message);
      setMessagesThisMonth(0);
      setCreditsUsedThisMonth(0);
      setCreditsLimit(0);
    } else {
      const usage = (monthlyUsageResult.data as UsageMonthlyRow | null) ?? null;
      setMessagesThisMonth(toNumber(usage?.messages_sent));
      setCreditsUsedThisMonth(toNumber(usage?.credits_used));
      setCreditsLimit(toNumber(usage?.credits_limit));
    }

    if (usageHistoryResult.error) {
      setErrorMessage((current) => current || usageHistoryResult.error.message);
      setAverageMonthlyUsage(0);
    } else {
      const usageHistoryRows =
        (usageHistoryResult.data as
          | Array<{ usage_month: string; messages_sent: number | null }>
          | null) ?? [];
      const totalMessages = usageHistoryRows.reduce(
        (sum, row) => sum + toNumber(row.messages_sent),
        0
      );
      setAverageMonthlyUsage(
        usageHistoryRows.length > 0
          ? Math.round(totalMessages / usageHistoryRows.length)
          : 0
      );
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleUpdateEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountStatus("");
    setErrorMessage("");

    const nextEmail = pendingEmail.trim();
    if (!nextEmail) {
      setAccountStatus("Please enter a valid email.");
      return;
    }

    setSavingAccount(true);
    const { error } = await supabase.auth.updateUser({ email: nextEmail });

    if (error) {
      setErrorMessage(error.message);
    } else {
      setAccountStatus("Email update requested. Check your inbox for confirmation.");
      setCurrentEmail(nextEmail);
    }
    setSavingAccount(false);
  };

  const handleUpdatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountStatus("");
    setErrorMessage("");

    if (newPassword.length < 8) {
      setAccountStatus("Password must be at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setAccountStatus("Password confirmation does not match.");
      return;
    }

    setSavingAccount(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });

    if (error) {
      setErrorMessage(error.message);
    } else {
      setAccountStatus("Password updated successfully.");
      setNewPassword("");
      setConfirmPassword("");
    }
    setSavingAccount(false);
  };

  const handleSaveTimezone = async () => {
    if (!userId) {
      return;
    }

    setAccountStatus("");
    setErrorMessage("");
    setSavingAccount(true);

    const { error } = await supabase
      .from("profiles")
      .update({ timezone })
      .eq("id", userId);

    if (error) {
      setErrorMessage(error.message);
    } else {
      setAccountStatus("Timezone updated.");
    }

    setSavingAccount(false);
  };

  const handleLogoutAllSessions = async () => {
    setAccountStatus("");
    setErrorMessage("");
    setSavingAccount(true);

    const { error } = await supabase.auth.signOut({ scope: "global" });

    if (error) {
      setErrorMessage(error.message);
      setSavingAccount(false);
      return;
    }

    router.replace("/login");
  };

  const handleSavePreferences = async () => {
    if (!userId) {
      return;
    }

    setPreferencesStatus("");
    setErrorMessage("");
    setSavingPreferences(true);

    const { error } = await supabase
      .from("profiles")
      .update({
        context_memory: contextMemory,
        auto_title_generation: autoTitleGeneration,
        response_style: responseStyle,
        default_language: defaultLanguage,
      })
      .eq("id", userId);

    if (error) {
      setErrorMessage(error.message);
    } else {
      setPreferencesStatus("AI preferences saved.");
    }

    setSavingPreferences(false);
  };

  const handleExportConversations = async () => {
    if (!userId) {
      return;
    }

    setPrivacyStatus("");
    setErrorMessage("");
    setExportingData(true);

    const { data: conversationsData, error: conversationsError } = await supabase
      .from("conversations")
      .select("id, title, created_at, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (conversationsError) {
      setErrorMessage(conversationsError.message);
      setExportingData(false);
      return;
    }

    const conversations = (conversationsData as ConversationExportRow[] | null) ?? [];
    const conversationIds = conversations.map((item) => item.id);

    let messages: MessageExportRow[] = [];

    if (conversationIds.length > 0) {
      const { data: messagesData, error: messagesError } = await supabase
        .from("messages")
        .select("id, conversation_id, role, content, created_at")
        .eq("user_id", userId)
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: true });

      if (messagesError) {
        setErrorMessage(messagesError.message);
        setExportingData(false);
        return;
      }

      messages = (messagesData as MessageExportRow[] | null) ?? [];
    }

    const groupedPayload = conversations.map((conversation) => ({
      ...conversation,
      messages: messages.filter(
        (message) => message.conversation_id === conversation.id
      ),
    }));

    const payload = {
      exported_at: new Date().toISOString(),
      user_id: userId,
      conversations: groupedPayload,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = `echo4-conversations-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(blobUrl);

    setPrivacyStatus("Conversations export downloaded.");
    setExportingData(false);
  };

  const handleConfirmDelete = async () => {
    if (!userId || !confirmAction) {
      return;
    }

    setErrorMessage("");
    setPrivacyStatus("");
    setProcessingDelete(true);

    if (confirmAction === "delete_conversations") {
      const { error } = await supabase
        .from("conversations")
        .delete()
        .eq("user_id", userId);

      if (error) {
        setErrorMessage(error.message);
      } else {
        setPrivacyStatus("All conversations were deleted.");
      }

      setProcessingDelete(false);
      setConfirmAction(null);
      setConfirmText("");
      await loadSettings();
      return;
    }

    const nowIso = new Date().toISOString();

    const { error: metadataError } = await supabase.auth.updateUser({
      data: {
        delete_requested: true,
        delete_requested_at: nowIso,
      },
    });

    if (metadataError) {
      setErrorMessage(metadataError.message);
      setProcessingDelete(false);
      return;
    }

    const { error: conversationsError } = await supabase
      .from("conversations")
      .delete()
      .eq("user_id", userId);

    if (conversationsError) {
      setErrorMessage(conversationsError.message);
      setProcessingDelete(false);
      return;
    }

    await supabase.auth.signOut({ scope: "global" });
    router.replace("/login");
  };

  if (loading) {
    return (
      <main className="app-shell flex items-center justify-center">
        <p className="text-sm text-[var(--muted)]">Loading settings...</p>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <section className="mx-auto w-full max-w-7xl space-y-5">
        <div className="text-sm text-[var(--muted)]">
          <Link href="/chat" className="hover:text-[var(--primary)]">
            Chat
          </Link>
          <span className="px-2">{">"}</span>
          <span className="text-[var(--primary)]">Settings</span>
        </div>

        <article className="hero-panel relative overflow-hidden rounded-3xl p-8 sm:p-10">
          <div className="absolute inset-x-8 top-8 h-px neon-line opacity-80" />
          <div className="absolute bottom-10 right-8 h-px w-1/2 neon-line opacity-70" />
          <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[var(--highlight-soft)] blur-3xl" />
          <h1 className="relative text-3xl font-semibold sm:text-4xl">Settings</h1>
          <p className="relative mt-3 text-base text-[#d8efe0]">
            Manage account access, billing, preferences, and data controls.
          </p>
        </article>

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-8">
            <article className="app-card rounded-3xl p-6 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                1) Account Settings
              </p>

              <div className="mt-5 grid gap-5 md:grid-cols-2">
                <form onSubmit={handleUpdateEmail} className="space-y-3">
                  <p className="text-sm font-medium text-[var(--primary)]">Change email</p>
                  <input
                    type="email"
                    value={pendingEmail}
                    onChange={(event) => setPendingEmail(event.target.value)}
                    className="input-base w-full rounded-xl px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingAccount}
                    className="btn-primary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
                  >
                    Update Email
                  </button>
                </form>

                <form onSubmit={handleUpdatePassword} className="space-y-3">
                  <p className="text-sm font-medium text-[var(--primary)]">
                    Change password
                  </p>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="New password"
                    className="input-base w-full rounded-xl px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Confirm password"
                    className="input-base w-full rounded-xl px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingAccount}
                    className="btn-primary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
                  >
                    Update Password
                  </button>
                </form>
              </div>

              <div className="mt-6 flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1">
                  <label className="mb-1 block text-sm font-medium text-[var(--primary)]">
                    Timezone
                  </label>
                  <select
                    value={timezone}
                    onChange={(event) => setTimezone(event.target.value)}
                    className="input-base w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {TIMEZONE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleSaveTimezone();
                  }}
                  disabled={savingAccount}
                  className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
                >
                  Save Timezone
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleLogoutAllSessions();
                  }}
                  disabled={savingAccount}
                  className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-sm font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-60"
                >
                  Logout All Sessions
                </button>
              </div>

              <p className="mt-4 text-sm text-[var(--muted)]">
                Current email: {currentEmail ?? "-"}
              </p>
              {accountStatus && (
                <p className="alert-success mt-3 rounded-xl px-3 py-2 text-sm">
                  {accountStatus}
                </p>
              )}
            </article>

            <article className="app-card rounded-3xl p-6 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                2) Billing & Subscription
              </p>

              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Current Plan
                  </p>
                  <p className="mt-2 text-xl font-semibold text-[var(--primary)]">
                    {planName ?? "-"}
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">Plan ID: {planId ?? "-"}</p>
                </div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Next Renewal
                  </p>
                  <p className="mt-2 text-xl font-semibold text-[var(--primary)]">
                    {nextRenewalDate}
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Period start: {formatDate(currentPeriodStart)}
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Monthly Credits
                  </p>
                  <p className="mt-2 text-xl font-semibold text-[var(--primary)]">
                    {planMonthlyCredits}
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Status: {planStatus ?? "-"}
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                  Monthly Price
                </p>
                <p className="mt-2 text-xl font-semibold text-[var(--primary)]">
                  {formatMoney(planPriceCents, planCurrency)}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                <Link
                  href="/#pricing"
                  className="btn-secondary inline-flex items-center rounded-xl px-4 py-2 text-sm font-medium transition"
                >
                  Manage Subscription
                </Link>
                <Link
                  href="/#pricing"
                  className="btn-primary inline-flex items-center rounded-xl px-4 py-2 text-sm font-medium transition"
                >
                  Upgrade / Downgrade
                </Link>
              </div>
            </article>

            <article className="app-card rounded-3xl p-6 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                4) AI Preferences
              </p>

              <div className="mt-5 space-y-3">
                <ToggleField
                  label="Context memory"
                  description="Remember context across turns."
                  enabled={contextMemory}
                  onChange={setContextMemory}
                />
                <ToggleField
                  label="Auto-title generation"
                  description="Generate titles from first user message."
                  enabled={autoTitleGeneration}
                  onChange={setAutoTitleGeneration}
                />
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-[var(--primary)]">
                    Response style
                  </label>
                  <select
                    value={responseStyle}
                    onChange={(event) =>
                      setResponseStyle(event.target.value as ResponseStyle)
                    }
                    className="input-base w-full rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="concise">Concise</option>
                    <option value="balanced">Balanced</option>
                    <option value="detailed">Detailed</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-[var(--primary)]">
                    Default language
                  </label>
                  <select
                    value={defaultLanguage}
                    onChange={(event) => setDefaultLanguage(event.target.value)}
                    className="input-base w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {LANGUAGE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  void handleSavePreferences();
                }}
                disabled={savingPreferences}
                className="btn-primary mt-5 rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
              >
                {savingPreferences ? "Saving..." : "Save Preferences"}
              </button>

              {preferencesStatus && (
                <p className="alert-success mt-3 rounded-xl px-3 py-2 text-sm">
                  {preferencesStatus}
                </p>
              )}
            </article>

            <article className="rounded-3xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-6 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--danger-text)]">
                5) Data & Privacy
              </p>
              <p className="mt-2 text-sm text-[var(--danger-text)]">
                Manage exports and destructive actions carefully.
              </p>

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void handleExportConversations();
                  }}
                  disabled={exportingData}
                  className="btn-secondary rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-60"
                >
                  {exportingData ? "Exporting..." : "Export Conversations"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmText("");
                    setConfirmAction("delete_conversations");
                  }}
                  className="rounded-xl border border-[var(--danger-border)] bg-white/60 px-4 py-2 text-sm font-medium text-[var(--danger-text)] transition hover:opacity-90"
                >
                  Delete All Conversations
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmText("");
                    setConfirmAction("delete_account");
                  }}
                  className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-sm font-medium text-[var(--danger-text)] transition hover:opacity-90"
                >
                  Delete Account
                </button>
              </div>

              {privacyStatus && (
                <p className="mt-3 rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-sm text-[var(--success-text)]">
                  {privacyStatus}
                </p>
              )}
            </article>
          </div>

          <div className="space-y-4 xl:col-span-4">
            <article className="app-card rounded-3xl p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                3) Usage & Limits
              </p>

              <div className="mt-4 space-y-3">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Credits remaining
                  </p>
                  <p className="mt-2 text-3xl font-semibold text-[var(--primary)]">
                    {creditsRemaining}
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Monthly limit
                  </p>
                  <p className="mt-2 text-2xl font-semibold text-[var(--primary)]">
                    {creditsLimit}
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Reset date
                  </p>
                  <p className="mt-2 text-base font-semibold text-[var(--primary)]">
                    {resetDate}
                  </p>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    Avg monthly usage
                  </p>
                  <p className="mt-2 text-2xl font-semibold text-[var(--primary)]">
                    {averageMonthlyUsage}
                  </p>
                </div>
              </div>

              <div className="mt-5">
                <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                  <span>Current monthly usage</span>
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
                <p className="mt-2 text-xs text-[var(--muted)]">
                  Messages this month: {messagesThisMonth}
                </p>
              </div>
            </article>

            <article className="app-card rounded-3xl p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                Quick Access
              </p>
              <div className="mt-4 space-y-2">
                <Link
                  href="/chat"
                  className="btn-secondary inline-flex w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-medium transition"
                >
                  Back to Chat
                </Link>
                <Link
                  href="/chat"
                  className="btn-primary inline-flex w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-medium transition"
                >
                  Open Chat
                </Link>
              </div>
            </article>
          </div>
        </div>

        {errorMessage && (
          <p className="alert-error rounded-xl px-3 py-2 text-sm">{errorMessage}</p>
        )}
      </section>

      <ConfirmModal
        action={confirmAction}
        confirmText={confirmText}
        setConfirmText={setConfirmText}
        onClose={() => {
          setConfirmAction(null);
          setConfirmText("");
        }}
        onConfirm={handleConfirmDelete}
        processing={processingDelete}
      />
    </main>
  );
}
