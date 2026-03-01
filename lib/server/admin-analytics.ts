import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getAdminProductIntelligence } from "@/lib/server/admin-product-intelligence";

const ACTIVE_STATUSES = new Set(["active", "trialing", "past_due"]);
const DAY_MS = 24 * 60 * 60 * 1000;

const toIsoDate = (value: Date) => value.toISOString().slice(0, 10);
const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const getDaysAgoIso = (days: number) => {
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  return new Date(now.getTime() - days * DAY_MS).toISOString();
};

const currencyFormat = (amountCents: number) => Number((amountCents / 100).toFixed(2));

type SubscriptionRow = {
  user_id: string | null;
  plan_id: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
  stripe_customer_id: string | null;
  subscription_plans:
    | {
        id: string | null;
        display_name: string | null;
        price_cents: number | null;
      }
    | Array<{
        id: string | null;
        display_name: string | null;
        price_cents: number | null;
      }>
    | null;
};

const extractPlan = (relation: SubscriptionRow["subscription_plans"]) => {
  if (!relation) {
    return null;
  }
  if (Array.isArray(relation)) {
    return relation[0] ?? null;
  }
  return relation;
};

export const getAdminDashboardAnalytics = async (input?: {
  page?: number;
  perPage?: number;
}) => {
  return getAdminProductIntelligence(input);
};

export const getLegacyAdminDashboardAnalytics = async () => {
  const adminClient = getSupabaseAdminClient();
  const now = Date.now();
  const last30Iso = getDaysAgoIso(30);

  const [{ data: subscriptions }, { data: invoices }] = await Promise.all([
    adminClient
      .from("user_subscriptions")
      .select(
        "user_id, plan_id, status, created_at, updated_at, stripe_customer_id, subscription_plans(id, display_name, price_cents)"
      ),
    adminClient
      .from("billing_invoices")
      .select("amount_paid_cents, created_at, status")
      .order("created_at", { ascending: true }),
  ]);

  const subscriptionRows = (subscriptions as SubscriptionRow[] | null) ?? [];
  const invoiceRows =
    (invoices as Array<{
      amount_paid_cents: number | null;
      created_at: string | null;
      status: string | null;
    }> | null) ?? [];

  const activeSubs = subscriptionRows.filter((row) =>
    ACTIVE_STATUSES.has((row.status ?? "").toLowerCase())
  );

  const mrrCents = activeSubs.reduce((sum, row) => {
    const plan = extractPlan(row.subscription_plans);
    return sum + toNumber(plan?.price_cents);
  }, 0);

  const totalRevenueCents = invoiceRows.reduce(
    (sum, row) => sum + Math.max(0, toNumber(row.amount_paid_cents)),
    0
  );

  const newSubs30 = subscriptionRows.filter((row) => {
    if (!row.created_at) {
      return false;
    }
    const createdAtMs = Date.parse(row.created_at);
    return Number.isFinite(createdAtMs) && createdAtMs >= Date.parse(last30Iso);
  }).length;

  const canceled30 = subscriptionRows.filter((row) => {
    if ((row.status ?? "").toLowerCase() !== "canceled" || !row.updated_at) {
      return false;
    }
    const updatedAtMs = Date.parse(row.updated_at);
    return Number.isFinite(updatedAtMs) && updatedAtMs >= Date.parse(last30Iso);
  }).length;

  const churnRate =
    activeSubs.length > 0 ? Number(((canceled30 / activeSubs.length) * 100).toFixed(2)) : 0;

  const revenueSeriesMap = new Map<string, number>();
  const growthSeriesMap = new Map<string, number>();

  for (let offset = 89; offset >= 0; offset -= 1) {
    const dayKey = toIsoDate(new Date(now - offset * DAY_MS));
    revenueSeriesMap.set(dayKey, 0);
    growthSeriesMap.set(dayKey, 0);
  }

  for (const row of invoiceRows) {
    if (!row.created_at) {
      continue;
    }
    const dayKey = toIsoDate(new Date(row.created_at));
    if (!revenueSeriesMap.has(dayKey)) {
      continue;
    }
    revenueSeriesMap.set(
      dayKey,
      (revenueSeriesMap.get(dayKey) ?? 0) + Math.max(0, toNumber(row.amount_paid_cents))
    );
  }

  for (const row of subscriptionRows) {
    if (!row.created_at) {
      continue;
    }
    const dayKey = toIsoDate(new Date(row.created_at));
    if (!growthSeriesMap.has(dayKey)) {
      continue;
    }
    growthSeriesMap.set(dayKey, (growthSeriesMap.get(dayKey) ?? 0) + 1);
  }

  return {
    widgets: {
      mrr: currencyFormat(mrrCents),
      total_revenue: currencyFormat(totalRevenueCents),
      active_subscribers: activeSubs.length,
      new_subscriptions_30d: newSubs30,
      cancellations_30d: canceled30,
      churn_rate_percent: churnRate,
    },
    revenue_series: [...revenueSeriesMap.entries()].map(([date, amountCents]) => ({
      date,
      revenue: currencyFormat(amountCents),
    })),
    subscription_growth_series: [...growthSeriesMap.entries()].map(([date, count]) => ({
      date,
      subscriptions: count,
    })),
  };
};

export const getAdminUsersPage = async (input: {
  search?: string;
  plan?: string;
  status?: string;
  page?: number;
  perPage?: number;
  includeE2E?: boolean;
}) => {
  const adminClient = getSupabaseAdminClient();
  const page = Math.max(1, input.page ?? 1);
  const perPage = Math.min(100, Math.max(10, input.perPage ?? 20));
  const search = (input.search ?? "").trim().toLowerCase();
  const planFilter = (input.plan ?? "").trim().toLowerCase();
  const statusFilter = (input.status ?? "").trim().toLowerCase();
  const includeE2E = input.includeE2E === true;

  const allAuthUsers: Array<{
    id: string;
    email?: string | null;
    created_at?: string | null;
    last_sign_in_at?: string | null;
    user_metadata?: Record<string, unknown> | null;
    raw_user_meta_data?: Record<string, unknown> | null;
  }> = [];
  const authFetchPerPage = 200;
  let authFetchPage = 1;
  let totalFromAuthApi: number | null = null;

  while (true) {
    const { data: authData, error: authError } = await adminClient.auth.admin.listUsers({
      page: authFetchPage,
      perPage: authFetchPerPage,
    });
    if (authError) {
      throw authError;
    }

    const batch = (authData?.users as Array<{
      id: string;
      email?: string | null;
      created_at?: string | null;
      last_sign_in_at?: string | null;
      user_metadata?: Record<string, unknown> | null;
      raw_user_meta_data?: Record<string, unknown> | null;
    }> | null) ?? [];
    allAuthUsers.push(...batch);
    totalFromAuthApi =
      typeof authData?.total === "number" ? authData.total : totalFromAuthApi;

    if (batch.length < authFetchPerPage) {
      break;
    }
    if (typeof totalFromAuthApi === "number" && allAuthUsers.length >= totalFromAuthApi) {
      break;
    }

    authFetchPage += 1;
  }

  const isE2EAuthUser = (user: {
    email?: string | null;
    user_metadata?: Record<string, unknown> | null;
    raw_user_meta_data?: Record<string, unknown> | null;
  }) => {
    const email = (user.email ?? "").toLowerCase();
    if (email.startsWith("e2e-")) {
      return true;
    }

    const metadata = user.user_metadata ?? user.raw_user_meta_data ?? null;
    if (!metadata || typeof metadata !== "object") {
      return false;
    }

    const e2eFlag = (metadata as Record<string, unknown>).e2e;
    if (e2eFlag === true) {
      return true;
    }
    if (typeof e2eFlag === "string" && e2eFlag.trim().toLowerCase() === "true") {
      return true;
    }

    return false;
  };

  const baseUsers = includeE2E ? allAuthUsers : allAuthUsers.filter((row) => !isE2EAuthUser(row));
  const userIds = baseUsers.map((row) => row.id);
  const chunkSize = 200;
  const userIdChunks: string[][] = [];
  for (let index = 0; index < userIds.length; index += chunkSize) {
    userIdChunks.push(userIds.slice(index, index + chunkSize));
  }

  const profileRows: Array<{ id: string; credits: number | null; created_at: string | null }> = [];
  const subscriptionRows: Array<{
    user_id: string;
    plan_id: string | null;
    status: string | null;
    stripe_customer_id: string | null;
    subscription_plans:
      | { display_name: string | null }
      | Array<{ display_name: string | null }>
      | null;
  }> = [];
  const adminStateRows: Array<{
    user_id: string;
    status: string | null;
    last_activity_at: string | null;
  }> = [];
  const purchaseRows: Array<{ user_id: string; credits_remaining: number | null }> = [];

  for (const chunk of userIdChunks) {
    const [profilesRes, subscriptionsRes, adminStateRes, purchasesRes] = await Promise.all([
      adminClient.from("profiles").select("id, credits, created_at").in("id", chunk),
      adminClient
        .from("user_subscriptions")
        .select(
          "user_id, plan_id, status, created_at, stripe_customer_id, subscription_plans(display_name)"
        )
        .in("user_id", chunk)
        .order("created_at", { ascending: false }),
      adminClient
        .from("user_admin_state")
        .select("user_id, status, last_activity_at")
        .in("user_id", chunk),
      adminClient
        .from("user_credit_purchases")
        .select("user_id, credits_remaining")
        .in("user_id", chunk)
        .gt("credits_remaining", 0),
    ]);

    if (profilesRes.error) throw profilesRes.error;
    if (subscriptionsRes.error) throw subscriptionsRes.error;
    if (adminStateRes.error) throw adminStateRes.error;
    if (purchasesRes.error) throw purchasesRes.error;

    profileRows.push(
      ...(((profilesRes.data as Array<{
        id: string;
        credits: number | null;
        created_at: string | null;
      }> | null) ?? []) as Array<{
        id: string;
        credits: number | null;
        created_at: string | null;
      }>)
    );

    subscriptionRows.push(
      ...(((subscriptionsRes.data as Array<{
        user_id: string;
        plan_id: string | null;
        status: string | null;
        stripe_customer_id: string | null;
        subscription_plans:
          | { display_name: string | null }
          | Array<{ display_name: string | null }>
          | null;
      }> | null) ?? []) as Array<{
        user_id: string;
        plan_id: string | null;
        status: string | null;
        stripe_customer_id: string | null;
        subscription_plans:
          | { display_name: string | null }
          | Array<{ display_name: string | null }>
          | null;
      }>)
    );

    adminStateRows.push(
      ...(((adminStateRes.data as Array<{
        user_id: string;
        status: string | null;
        last_activity_at: string | null;
      }> | null) ?? []) as Array<{
        user_id: string;
        status: string | null;
        last_activity_at: string | null;
      }>)
    );

    purchaseRows.push(
      ...(((purchasesRes.data as Array<{
        user_id: string;
        credits_remaining: number | null;
      }> | null) ?? []) as Array<{
        user_id: string;
        credits_remaining: number | null;
      }>)
    );
  }

  const profileMap = new Map<string, { credits: number; created_at: string | null }>();
  for (const row of profileRows) {
    profileMap.set(row.id, {
      credits: toNumber(row.credits),
      created_at: row.created_at ?? null,
    });
  }

  const latestSubscriptionMap = new Map<
    string,
    {
      plan_id: string | null;
      plan_display: string | null;
      status: string | null;
      stripe_customer_id: string | null;
    }
  >();
  for (const row of subscriptionRows) {
    if (latestSubscriptionMap.has(row.user_id)) {
      continue;
    }
    const planRelation = Array.isArray(row.subscription_plans)
      ? row.subscription_plans[0]
      : row.subscription_plans;
    latestSubscriptionMap.set(row.user_id, {
      plan_id: row.plan_id ?? null,
      plan_display: planRelation?.display_name ?? row.plan_id ?? null,
      status: row.status ?? null,
      stripe_customer_id: row.stripe_customer_id ?? null,
    });
  }

  const adminStateMap = new Map<string, { status: string | null; last_activity_at: string | null }>();
  for (const row of adminStateRows) {
    adminStateMap.set(row.user_id, {
      status: row.status ?? null,
      last_activity_at: row.last_activity_at ?? null,
    });
  }

  const purchaseCreditsMap = new Map<string, number>();
  for (const row of purchaseRows) {
    purchaseCreditsMap.set(
      row.user_id,
      (purchaseCreditsMap.get(row.user_id) ?? 0) + toNumber(row.credits_remaining)
    );
  }

  const rows = baseUsers
    .map((user) => {
      const profile = profileMap.get(user.id);
      const sub = latestSubscriptionMap.get(user.id);
      const adminState = adminStateMap.get(user.id);
      const purchasedCredits = purchaseCreditsMap.get(user.id) ?? 0;
      const profileCredits = profile?.credits ?? 0;
      const totalCredits = profileCredits + purchasedCredits;
      const userStatus = adminState?.status ?? "active";

      return {
        id: user.id,
        email: user.email ?? "",
        plan: sub?.plan_id ?? null,
        plan_display: sub?.plan_display ?? null,
        remaining_credits: totalCredits,
        created_at: profile?.created_at ?? user.created_at ?? null,
        last_activity_at: adminState?.last_activity_at ?? user.last_sign_in_at ?? null,
        stripe_customer_id: sub?.stripe_customer_id ?? null,
        status: userStatus,
      };
    })
    .filter((row) => {
      if (search.length > 0) {
        const haystack = `${row.email} ${row.id}`.toLowerCase();
        if (!haystack.includes(search)) {
          return false;
        }
      }

      if (planFilter.length > 0) {
        const normalizedPlan = (row.plan ?? "").toLowerCase();
        const normalizedPlanDisplay = (row.plan_display ?? "").toLowerCase().replace(/\s+/g, "_");
        if (planFilter === "free") {
          if (normalizedPlan.length > 0 || normalizedPlanDisplay.length > 0) {
            return false;
          }
        } else if (normalizedPlan !== planFilter && normalizedPlanDisplay !== planFilter) {
          return false;
        }
      }

      if (statusFilter.length > 0) {
        if ((row.status ?? "").toLowerCase() !== statusFilter) {
          return false;
        }
      }

      return true;
    });

  const offset = (page - 1) * perPage;
  const pagedRows = rows.slice(offset, offset + perPage);

  return {
    page,
    per_page: perPage,
    include_e2e: includeE2E,
    total_from_auth_api: totalFromAuthApi,
    total_after_e2e_filter: baseUsers.length,
    total_filtered: rows.length,
    rows: pagedRows,
  };
};

export const getAdminLedgerPage = async (input: {
  userId?: string;
  type?: string;
  from?: string;
  to?: string;
  limit?: number;
}) => {
  const adminClient = getSupabaseAdminClient();
  const limit = Math.min(500, Math.max(20, input.limit ?? 200));

  let query = adminClient
    .from("credit_ledger")
    .select(
      "id, user_id, operation, reason, source, credits_delta, balance_before, balance_after, stripe_event_id, stripe_reference, metadata, created_at"
    )
    .order("id", { ascending: false })
    .limit(limit);

  if (input.userId) {
    query = query.eq("user_id", input.userId);
  }
  if (input.type) {
    query = query.eq("operation", input.type);
  }
  if (input.from) {
    query = query.gte("created_at", input.from);
  }
  if (input.to) {
    query = query.lte("created_at", input.to);
  }

  const { data, error } = await query;
  if (error) {
    throw error;
  }

  const rows =
    (data as Array<{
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
    }> | null) ?? [];

  const chronological = [...rows].sort((a, b) => a.id - b.id);
  const lastBalanceByUser = new Map<string, number>();
  const mismatchById = new Set<number>();

  for (const row of chronological) {
    const userId = row.user_id ?? "";
    if (!userId) {
      continue;
    }
    const prev = lastBalanceByUser.get(userId);
    const before = toNumber(row.balance_before);
    const after = toNumber(row.balance_after);
    const delta = toNumber(row.credits_delta);

    if (prev !== undefined && prev !== before) {
      mismatchById.add(row.id);
    }
    if (before + delta !== after) {
      mismatchById.add(row.id);
    }

    lastBalanceByUser.set(userId, after);
  }

  return rows.map((row) => ({
    ...row,
    has_mismatch: mismatchById.has(row.id),
  }));
};

export const getAdminMonitoringAnalytics = async () => {
  const adminClient = getSupabaseAdminClient();
  const last30Iso = getDaysAgoIso(30);

  const [{ data: metrics }, { data: webhookRows }] = await Promise.all([
    adminClient
      .from("ai_request_metrics")
      .select(
        "user_id, route, success, estimated_total_tokens, estimated_cost_usd, created_at"
      )
      .gte("created_at", last30Iso),
    adminClient
      .from("stripe_webhook_events")
      .select("status, created_at")
      .gte("created_at", last30Iso),
  ]);

  const metricRows =
    (metrics as Array<{
      user_id: string | null;
      route: string | null;
      success: boolean | null;
      estimated_total_tokens: number | null;
      estimated_cost_usd: number | null;
      created_at: string | null;
    }> | null) ?? [];

  const webhookErrorCount = ((webhookRows as Array<{ status: string | null }> | null) ?? []).filter(
    (row) => (row.status ?? "").toLowerCase() === "failed"
  ).length;

  const dailyMap = new Map<string, { requests: number; tokens: number; cost: number }>();
  const tokensByUser = new Map<string, number>();
  const costByUser = new Map<string, number>();

  for (const row of metricRows) {
    if (!row.created_at) {
      continue;
    }

    const day = toIsoDate(new Date(row.created_at));
    const current = dailyMap.get(day) ?? { requests: 0, tokens: 0, cost: 0 };
    current.requests += 1;
    current.tokens += toNumber(row.estimated_total_tokens);
    current.cost += toNumber(row.estimated_cost_usd);
    dailyMap.set(day, current);

    if (row.user_id) {
      tokensByUser.set(row.user_id, (tokensByUser.get(row.user_id) ?? 0) + toNumber(row.estimated_total_tokens));
      costByUser.set(row.user_id, (costByUser.get(row.user_id) ?? 0) + toNumber(row.estimated_cost_usd));
    }
  }

  const totalRequests = metricRows.length;
  const totalTokens = metricRows.reduce((sum, row) => sum + toNumber(row.estimated_total_tokens), 0);
  const totalCost = metricRows.reduce((sum, row) => sum + toNumber(row.estimated_cost_usd), 0);
  const openAiErrorCount = metricRows.filter((row) => row.success === false).length;

  const topTokensUsers = [...tokensByUser.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([user_id, tokens]) => ({ user_id, tokens }));

  const topCostUsers = [...costByUser.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([user_id, cost]) => ({ user_id, cost: Number(cost.toFixed(6)) }));

  const dailySeries = [...dailyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({
      date,
      requests: value.requests,
      tokens: value.tokens,
      cost: Number(value.cost.toFixed(6)),
    }));

  return {
    summary: {
      ai_requests_30d: totalRequests,
      total_tokens_30d: totalTokens,
      estimated_cost_usd_30d: Number(totalCost.toFixed(6)),
      openai_api_errors_30d: openAiErrorCount,
      stripe_webhook_errors_30d: webhookErrorCount,
    },
    tokens_per_user_top10: topTokensUsers,
    expensive_users_top10: topCostUsers,
    daily_series: dailySeries,
  };
};

export type AdminLogSection = "stripe_webhooks" | "system_events" | "admin_actions";

type AdminLogsSectionInput = {
  section: AdminLogSection;
  page?: number;
  limit?: number;
};

const getPagedBounds = (pageValue?: number, limitValue?: number) => {
  const page = Math.max(1, pageValue ?? 1);
  const limit = Math.min(500, Math.max(20, limitValue ?? 50));
  const from = (page - 1) * limit;
  const to = from + limit - 1;
  return { page, limit, from, to };
};

export const getAdminLogsCounts = async () => {
  const adminClient = getSupabaseAdminClient();

  const [webhooksCountRes, systemCountRes, adminCountRes] = await Promise.all([
    adminClient
      .from("stripe_webhook_events")
      .select("event_id", { count: "exact", head: true }),
    adminClient
      .from("system_event_logs")
      .select("id", { count: "exact", head: true }),
    adminClient
      .from("admin_action_logs")
      .select("id", { count: "exact", head: true }),
  ]);

  if (webhooksCountRes.error) throw webhooksCountRes.error;
  if (systemCountRes.error) throw systemCountRes.error;
  if (adminCountRes.error) throw adminCountRes.error;

  return {
    stripe_webhooks: webhooksCountRes.count ?? 0,
    system_events: systemCountRes.count ?? 0,
    admin_actions: adminCountRes.count ?? 0,
  };
};

export const getAdminLogsSection = async (input: AdminLogsSectionInput) => {
  const adminClient = getSupabaseAdminClient();
  const { section } = input;
  const { page, limit, from, to } = getPagedBounds(input.page, input.limit);

  if (section === "stripe_webhooks") {
    const query = adminClient
      .from("stripe_webhook_events")
      .select(
        "event_id, event_type, status, attempt_count, last_error, created_at, updated_at",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(from, to);

    const result = await query;
    if (result.error) throw result.error;

    return {
      section,
      page,
      limit,
      total: result.count ?? 0,
      total_pages: Math.max(1, Math.ceil((result.count ?? 0) / limit)),
      rows: result.data ?? [],
    };
  }

  if (section === "system_events") {
    const query = adminClient
      .from("system_event_logs")
      .select("id, event_type, severity, user_id, actor_user_id, route, payload, created_at", {
        count: "exact",
      })
      .order("created_at", { ascending: false })
      .range(from, to);

    const result = await query;
    if (result.error) throw result.error;

    return {
      section,
      page,
      limit,
      total: result.count ?? 0,
      total_pages: Math.max(1, Math.ceil((result.count ?? 0) / limit)),
      rows: result.data ?? [],
    };
  }

  const query = adminClient
    .from("admin_action_logs")
    .select(
      "id, admin_user_id, admin_email, admin_role, action_type, target_user_id, payload_before, payload_after, metadata, ip_address, user_agent, created_at",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  const result = await query;
  if (result.error) throw result.error;

  return {
    section,
    page,
    limit,
    total: result.count ?? 0,
    total_pages: Math.max(1, Math.ceil((result.count ?? 0) / limit)),
    rows: result.data ?? [],
  };
};
