import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getAdminDashboardAnalytics } from "@/lib/server/admin-analytics";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const dashboard = await getAdminDashboardAnalytics();
    const adminClient = getSupabaseAdminClient();

    const { data: subscriptions, error: subscriptionsError } = await adminClient
      .from("user_subscriptions")
      .select("plan_id, status, subscription_plans(display_name, price_cents)")
      .order("created_at", { ascending: false });
    if (subscriptionsError) {
      throw subscriptionsError;
    }

    const planMap = new Map<string, { subscribers: number; mrr_cents: number }>();
    for (const row of
      (subscriptions as Array<{
        plan_id: string | null;
        status: string | null;
        subscription_plans:
          | { display_name: string | null; price_cents: number | null }
          | Array<{ display_name: string | null; price_cents: number | null }>
          | null;
      }> | null) ?? []) {
      const status = (row.status ?? "").toLowerCase();
      if (status !== "active" && status !== "trialing" && status !== "past_due") {
        continue;
      }

      const relation = Array.isArray(row.subscription_plans)
        ? row.subscription_plans[0]
        : row.subscription_plans;
      const planName = relation?.display_name ?? row.plan_id ?? "Unknown";
      const current = planMap.get(planName) ?? { subscribers: 0, mrr_cents: 0 };
      current.subscribers += 1;
      current.mrr_cents += Math.max(0, toNumber(relation?.price_cents));
      planMap.set(planName, current);
    }

    const breakdown = [...planMap.entries()]
      .map(([plan, value]) => ({
        plan,
        subscribers: value.subscribers,
        mrr: Number((value.mrr_cents / 100).toFixed(2)),
      }))
      .sort((a, b) => b.mrr - a.mrr);

    return NextResponse.json({
      widgets: dashboard.widgets,
      revenue_series: dashboard.revenue_series,
      subscription_growth_series: dashboard.subscription_growth_series,
      plan_breakdown: breakdown,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load revenue analytics.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

