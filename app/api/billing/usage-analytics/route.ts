import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type UsagePreset = "7d" | "30d" | "90d" | "365d" | "custom";

type CreditLedgerUsageRow = {
  created_at: string | null;
  credits_delta: number | null;
};

type AiRequestUsageRow = {
  created_at: string | null;
  estimated_total_tokens: number | null;
};

type DailyAggregate = {
  date: string;
  credits_consumed: number;
  requests: number;
  tokens: number;
};

type SubscriptionPlanRow = {
  monthly_credits: number | null;
};

type SubscriptionRow = {
  status: string | null;
  current_period_end: string | null;
  subscription_plans: SubscriptionPlanRow | SubscriptionPlanRow[] | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfUtcDay = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const addUtcDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

const toIsoDay = (date: Date) => date.toISOString().slice(0, 10);

const parseIsoDay = (value: string) => {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return null;
  }

  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return startOfUtcDay(parsed);
};

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code === "42P01" || maybeError.code === "PGRST205") {
    return true;
  }

  const errorText = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return (
    (errorText.includes("relation") && errorText.includes("does not exist")) ||
    (errorText.includes("could not find the table") && errorText.includes("schema cache"))
  );
};

const toNonNegativeNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

const resolveRange = (request: Request) => {
  const url = new URL(request.url);
  const presetParam = (url.searchParams.get("preset") ?? "30d").trim().toLowerCase();
  const preset: UsagePreset =
    presetParam === "7d" ||
    presetParam === "30d" ||
    presetParam === "90d" ||
    presetParam === "365d" ||
    presetParam === "custom"
      ? (presetParam as UsagePreset)
      : "30d";

  const today = startOfUtcDay(new Date());
  const presetDaysMap: Record<Exclude<UsagePreset, "custom">, number> = {
    "7d": 7,
    "30d": 30,
    "90d": 90,
    "365d": 365,
  };

  if (preset !== "custom") {
    const days = presetDaysMap[preset];
    const toDay = today;
    const fromDay = addUtcDays(toDay, -days + 1);
    return {
      preset,
      fromDay,
      toDay,
      days,
    };
  }

  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");

  if (!fromParam || !toParam) {
    return {
      error: "For preset=custom, `from` and `to` (YYYY-MM-DD) are required.",
    } as const;
  }

  const parsedFrom = parseIsoDay(fromParam);
  const parsedTo = parseIsoDay(toParam);

  if (!parsedFrom || !parsedTo) {
    return {
      error: "Invalid custom range. Use YYYY-MM-DD for `from` and `to`.",
    } as const;
  }

  if (parsedFrom.getTime() > parsedTo.getTime()) {
    return {
      error: "`from` must be before or equal to `to`.",
    } as const;
  }

  const maxDays = 365;
  const rawDays = Math.floor((parsedTo.getTime() - parsedFrom.getTime()) / DAY_MS) + 1;
  if (rawDays > maxDays) {
    return {
      error: `Custom range is too large. Maximum ${maxDays} days.`,
    } as const;
  }

  return {
    preset,
    fromDay: parsedFrom,
    toDay: parsedTo,
    days: rawDays,
  };
};

const buildEmptySeries = (fromDay: Date, toDay: Date) => {
  const rows: DailyAggregate[] = [];
  for (
    let cursor = fromDay.getTime();
    cursor <= toDay.getTime();
    cursor += DAY_MS
  ) {
    const day = new Date(cursor);
    rows.push({
      date: toIsoDay(day),
      credits_consumed: 0,
      requests: 0,
      tokens: 0,
    });
  }
  return rows;
};

const computeWindowSums = (
  creditsPerDay: Map<string, number>,
  todayDay: Date,
  currentWindowDays: number
) => {
  let current = 0;
  let previous = 0;

  for (let i = 0; i < currentWindowDays; i += 1) {
    const currentDay = toIsoDay(addUtcDays(todayDay, -i));
    current += creditsPerDay.get(currentDay) ?? 0;

    const previousDay = toIsoDay(addUtcDays(todayDay, -(i + currentWindowDays)));
    previous += creditsPerDay.get(previousDay) ?? 0;
  }

  return { current, previous };
};

const computeTrendPercent = (current: number, previous: number) => {
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Number((((current - previous) / previous) * 100).toFixed(2));
};

const extractSubscriptionPlan = (
  value: SubscriptionPlanRow | SubscriptionPlanRow[] | null | undefined
) => {
  if (!value) {
    return null;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return null;
    }
    return value[0] ?? null;
  }

  return value;
};

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const resolvedRange = resolveRange(request);
    if ("error" in resolvedRange) {
      return NextResponse.json({ error: resolvedRange.error }, { status: 400 });
    }

    const { preset, fromDay, toDay, days } = resolvedRange;
    const adminClient = getSupabaseAdminClient();
    const rangeStartIso = fromDay.toISOString();
    const rangeEndIso = new Date(toDay.getTime() + DAY_MS - 1).toISOString();

    const [ledgerRangeResult, aiMetricsRangeResult] = await Promise.all([
      adminClient
        .from("credit_ledger")
        .select("created_at, credits_delta")
        .eq("user_id", user.id)
        .lt("credits_delta", 0)
        .gte("created_at", rangeStartIso)
        .lte("created_at", rangeEndIso)
        .order("created_at", { ascending: true }),
      adminClient
        .from("ai_request_metrics")
        .select("created_at, estimated_total_tokens")
        .eq("user_id", user.id)
        .gte("created_at", rangeStartIso)
        .lte("created_at", rangeEndIso)
        .order("created_at", { ascending: true }),
    ]);

    if (ledgerRangeResult.error && !isMissingRelationError(ledgerRangeResult.error)) {
      throw ledgerRangeResult.error;
    }
    if (aiMetricsRangeResult.error && !isMissingRelationError(aiMetricsRangeResult.error)) {
      throw aiMetricsRangeResult.error;
    }

    const series = buildEmptySeries(fromDay, toDay);
    const byDate = new Map(series.map((row) => [row.date, row]));

    for (const row of (ledgerRangeResult.data as CreditLedgerUsageRow[] | null) ?? []) {
      if (!row.created_at) {
        continue;
      }
      const dateKey = row.created_at.slice(0, 10);
      const target = byDate.get(dateKey);
      if (!target) {
        continue;
      }
      const delta =
        typeof row.credits_delta === "number" &&
        Number.isFinite(row.credits_delta) &&
        row.credits_delta < 0
          ? Math.abs(row.credits_delta)
          : 0;
      target.credits_consumed += delta;
    }

    for (const row of (aiMetricsRangeResult.data as AiRequestUsageRow[] | null) ?? []) {
      if (!row.created_at) {
        continue;
      }
      const dateKey = row.created_at.slice(0, 10);
      const target = byDate.get(dateKey);
      if (!target) {
        continue;
      }
      target.requests += 1;
      target.tokens += Math.round(toNonNegativeNumber(row.estimated_total_tokens));
    }

    const normalizedSeries = series.map((row) => ({
      ...row,
      credits_consumed: Number(row.credits_consumed.toFixed(2)),
    }));

    const creditsConsumedTotal = normalizedSeries.reduce(
      (sum, row) => sum + row.credits_consumed,
      0
    );
    const requestsTotal = normalizedSeries.reduce((sum, row) => sum + row.requests, 0);
    const tokensTotal = normalizedSeries.reduce((sum, row) => sum + row.tokens, 0);
    const avgTokensPerRequest =
      requestsTotal > 0 ? Number((tokensTotal / requestsTotal).toFixed(2)) : 0;
    const avgCreditsPerRequest =
      requestsTotal > 0 ? Number((creditsConsumedTotal / requestsTotal).toFixed(4)) : 0;

    const kpiWindowStart = addUtcDays(startOfUtcDay(new Date()), -59);
    const kpiWindowStartIso = kpiWindowStart.toISOString();
    const kpiWindowEndIso = new Date(startOfUtcDay(new Date()).getTime() + DAY_MS - 1).toISOString();
    const ledgerKpiResult = await adminClient
      .from("credit_ledger")
      .select("created_at, credits_delta")
      .eq("user_id", user.id)
      .lt("credits_delta", 0)
      .gte("created_at", kpiWindowStartIso)
      .lte("created_at", kpiWindowEndIso);

    if (ledgerKpiResult.error && !isMissingRelationError(ledgerKpiResult.error)) {
      throw ledgerKpiResult.error;
    }

    const creditsPerDay = new Map<string, number>();
    for (const row of (ledgerKpiResult.data as CreditLedgerUsageRow[] | null) ?? []) {
      if (!row.created_at) {
        continue;
      }
      const dateKey = row.created_at.slice(0, 10);
      const current = creditsPerDay.get(dateKey) ?? 0;
      const delta = row.credits_delta ?? 0;
      if (delta < 0) {
        creditsPerDay.set(dateKey, current + Math.abs(delta));
      }
    }

    const todayDay = startOfUtcDay(new Date());
    const credits7 = computeWindowSums(creditsPerDay, todayDay, 7);
    const credits30 = computeWindowSums(creditsPerDay, todayDay, 30);

    const currentMonthStart = new Date(
      Date.UTC(todayDay.getUTCFullYear(), todayDay.getUTCMonth(), 1)
    );
    const nextMonthStart = new Date(
      Date.UTC(todayDay.getUTCFullYear(), todayDay.getUTCMonth() + 1, 1)
    );
    const daysInCurrentMonth = Math.max(
      1,
      Math.floor((nextMonthStart.getTime() - currentMonthStart.getTime()) / DAY_MS)
    );
    const daysElapsedInCurrentMonth =
      Math.floor((todayDay.getTime() - currentMonthStart.getTime()) / DAY_MS) + 1;

    const monthStartIso = currentMonthStart.toISOString();
    const monthEndIso = new Date(todayDay.getTime() + DAY_MS - 1).toISOString();

    const [monthLedgerResult, subscriptionResult] = await Promise.all([
      adminClient
        .from("credit_ledger")
        .select("created_at, credits_delta")
        .eq("user_id", user.id)
        .lt("credits_delta", 0)
        .gte("created_at", monthStartIso)
        .lte("created_at", monthEndIso),
      adminClient
        .from("user_subscriptions")
        .select("status, current_period_end, subscription_plans(monthly_credits)")
        .eq("user_id", user.id)
        .in("status", ["trialing", "active", "past_due"])
        .order("current_period_end", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (monthLedgerResult.error && !isMissingRelationError(monthLedgerResult.error)) {
      throw monthLedgerResult.error;
    }
    if (subscriptionResult.error && !isMissingRelationError(subscriptionResult.error)) {
      throw subscriptionResult.error;
    }

    const creditsConsumedMonthToDate = ((monthLedgerResult.data as CreditLedgerUsageRow[] | null) ?? [])
      .reduce((sum, row) => {
        const delta = row.credits_delta ?? 0;
        return delta < 0 ? sum + Math.abs(delta) : sum;
      }, 0);

    const projectedMonthlyUsage =
      daysElapsedInCurrentMonth > 0
        ? Number(
            (
              (creditsConsumedMonthToDate / daysElapsedInCurrentMonth) *
              daysInCurrentMonth
            ).toFixed(2)
          )
        : 0;

    const activeSubscription = (subscriptionResult.data as SubscriptionRow | null) ?? null;
    const plan = extractSubscriptionPlan(activeSubscription?.subscription_plans);
    const planMonthlyCredits =
      typeof plan?.monthly_credits === "number" && Number.isFinite(plan.monthly_credits)
        ? Math.max(0, Math.floor(plan.monthly_credits))
        : null;

    return NextResponse.json({
      range: {
        preset,
        from: toIsoDay(fromDay),
        to: toIsoDay(toDay),
        days,
      },
      kpis: {
        credits_consumed_total: Number(creditsConsumedTotal.toFixed(2)),
        credits_consumed_7d: Number(credits7.current.toFixed(2)),
        credits_consumed_30d: Number(credits30.current.toFixed(2)),
        trend_7d_percent: computeTrendPercent(credits7.current, credits7.previous),
        trend_30d_percent: computeTrendPercent(credits30.current, credits30.previous),
        average_daily_credits: Number((creditsConsumedTotal / Math.max(days, 1)).toFixed(2)),
        requests_total: requestsTotal,
        tokens_total: tokensTotal,
        avg_tokens_per_request: avgTokensPerRequest,
        avg_credits_per_request: avgCreditsPerRequest,
      },
      month_to_date: {
        from: toIsoDay(currentMonthStart),
        to: toIsoDay(todayDay),
        days_elapsed: daysElapsedInCurrentMonth,
        total_days: daysInCurrentMonth,
        credits_consumed: Number(creditsConsumedMonthToDate.toFixed(2)),
        projected_credits: projectedMonthlyUsage,
      },
      plan_limit_credits: planMonthlyCredits,
      series: normalizedSeries,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load usage analytics.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
