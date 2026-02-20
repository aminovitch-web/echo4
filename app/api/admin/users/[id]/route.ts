import { NextResponse } from "next/server";
import { requireAdminFromSessionCookie } from "@/lib/server/admin";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const { id } = await context.params;
    if (!id || id.trim().length === 0) {
      return NextResponse.json({ error: "User id is required." }, { status: 400 });
    }

    const userId = id.trim();
    const adminClient = getSupabaseAdminClient();

    const [
      authUserRes,
      profileRes,
      preferencesRes,
      adminStateRes,
      subscriptionsRes,
      ledgerRes,
      purchasesRes,
      invoiceRes,
      messagesCountRes,
      aiMetricsRes,
      timelineRes,
    ] = await Promise.all([
      adminClient.auth.admin.getUserById(userId),
      adminClient.from("profiles").select("*").eq("id", userId).maybeSingle(),
      adminClient.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
      adminClient.from("user_admin_state").select("*").eq("user_id", userId).maybeSingle(),
      adminClient
        .from("user_subscriptions")
        .select(
          "id, plan_id, status, provider, provider_subscription_id, current_period_start, current_period_end, cancel_at_period_end, stripe_customer_id, stripe_subscription_id, created_at, updated_at"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      adminClient
        .from("credit_ledger")
        .select(
          "id, operation, reason, source, credits_delta, balance_before, balance_after, stripe_event_id, stripe_reference, metadata, created_at"
        )
        .eq("user_id", userId)
        .order("id", { ascending: false })
        .limit(200),
      adminClient
        .from("user_credit_purchases")
        .select("credits_granted, credits_remaining, expires_at, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      adminClient
        .from("billing_invoices")
        .select("amount_paid_cents, status, created_at")
        .eq("user_id", userId),
      adminClient
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
      adminClient
        .from("ai_request_metrics")
        .select(
          "route, estimated_total_tokens, estimated_cost_usd, success, created_at"
        )
        .eq("user_id", userId),
      adminClient
        .from("user_activity_timeline")
        .select("user_id, event_at, event_type, reference_id, payload")
        .eq("user_id", userId)
        .order("event_at", { ascending: false })
        .limit(300),
    ]);

    if (authUserRes.error) {
      return NextResponse.json({ error: authUserRes.error.message }, { status: 500 });
    }
    if (profileRes.error) throw profileRes.error;
    if (preferencesRes.error) throw preferencesRes.error;
    if (adminStateRes.error) throw adminStateRes.error;
    if (subscriptionsRes.error) throw subscriptionsRes.error;
    if (ledgerRes.error) throw ledgerRes.error;
    if (purchasesRes.error) throw purchasesRes.error;
    if (invoiceRes.error) throw invoiceRes.error;
    if (messagesCountRes.error) throw messagesCountRes.error;
    if (aiMetricsRes.error) throw aiMetricsRes.error;
    if (timelineRes.error) throw timelineRes.error;

    const authUser = authUserRes.data.user;
    if (!authUser) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    const purchases =
      (purchasesRes.data as Array<{
        credits_granted: number | null;
        credits_remaining: number | null;
        expires_at: string | null;
        created_at: string | null;
      }> | null) ?? [];

    const ledger =
      (ledgerRes.data as Array<{
        id: number;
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

    const invoices =
      (invoiceRes.data as Array<{
        amount_paid_cents: number | null;
        status: string | null;
        created_at: string | null;
      }> | null) ?? [];

    const aiMetrics =
      (aiMetricsRes.data as Array<{
        route: string | null;
        estimated_total_tokens: number | null;
        estimated_cost_usd: number | null;
        success: boolean | null;
      }> | null) ?? [];

    const totalCreditsPurchased = purchases.reduce(
      (sum, row) => sum + toNumber(row.credits_granted),
      0
    );
    const totalCreditsConsumed = Math.abs(
      ledger.reduce((sum, row) => {
        const delta = toNumber(row.credits_delta);
        return delta < 0 ? sum + delta : sum;
      }, 0)
    );
    const totalRevenueCents = invoices.reduce(
      (sum, row) => sum + Math.max(0, toNumber(row.amount_paid_cents)),
      0
    );
    const messageCount = messagesCountRes.count ?? 0;
    const tokenUsageTotal = aiMetrics.reduce(
      (sum, row) => sum + toNumber(row.estimated_total_tokens),
      0
    );
    const tokenCostTotal = aiMetrics.reduce(
      (sum, row) => sum + toNumber(row.estimated_cost_usd),
      0
    );

    const tokenBreakdownMap = new Map<string, number>();
    for (const row of aiMetrics) {
      const routeKey = row.route ?? "unknown";
      tokenBreakdownMap.set(
        routeKey,
        (tokenBreakdownMap.get(routeKey) ?? 0) + toNumber(row.estimated_total_tokens)
      );
    }

    const tokenBreakdown = [...tokenBreakdownMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([route, tokens]) => ({ route, tokens }));

    const timeline =
      (timelineRes.data as Array<{
        user_id: string | null;
        event_at: string | null;
        event_type: string | null;
        reference_id: string | null;
        payload: Record<string, unknown> | null;
      }> | null) ?? [];

    return NextResponse.json({
      user: {
        id: authUser.id,
        email: authUser.email ?? null,
        created_at: authUser.created_at ?? null,
        last_sign_in_at: authUser.last_sign_in_at ?? null,
        raw_user_meta_data: authUser.user_metadata ?? {},
      },
      profile: profileRes.data ?? null,
      preferences: preferencesRes.data ?? null,
      admin_state: adminStateRes.data ?? null,
      subscriptions: subscriptionsRes.data ?? [],
      ledger,
      timeline,
      totals: {
        credits_purchased: totalCreditsPurchased,
        credits_consumed: totalCreditsConsumed,
        revenue_generated_eur: Number((totalRevenueCents / 100).toFixed(2)),
        message_count: messageCount,
        token_usage_total: tokenUsageTotal,
        token_cost_total_usd: Number(tokenCostTotal.toFixed(6)),
        token_usage_breakdown: tokenBreakdown,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load user detail.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
