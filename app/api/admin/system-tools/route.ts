import { NextResponse } from "next/server";
import { applyPlanMonthlyCredits, grantCreditPackPurchase } from "@/lib/server/billing";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import {
  logAdminAction,
  requireAdminFromSessionCookie,
} from "@/lib/server/admin";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type Body = {
  action?: unknown;
  user_id?: unknown;
  plan_id?: unknown;
  pack_id?: unknown;
  event_id?: unknown;
};

const asString = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const getUserTotalCredits = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const [{ data: profile }, { data: purchases }] = await Promise.all([
    adminClient.from("profiles").select("credits").eq("id", userId).maybeSingle(),
    adminClient
      .from("user_credit_purchases")
      .select("credits_remaining, expires_at")
      .eq("user_id", userId)
      .gt("credits_remaining", 0),
  ]);

  const profileCredits =
    profile && typeof profile.credits === "number" && profile.credits > 0 ? profile.credits : 0;
  const nowMs = Date.now();
  const purchasedCredits = ((purchases as Array<{
    credits_remaining: number | null;
    expires_at: string | null;
  }> | null) ?? []).reduce((sum, row) => {
    const remaining =
      typeof row.credits_remaining === "number" && row.credits_remaining > 0
        ? Math.floor(row.credits_remaining)
        : 0;
    if (remaining <= 0) {
      return sum;
    }

    const expiresAtMs = row.expires_at ? Date.parse(row.expires_at) : Number.NaN;
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
      return sum;
    }

    return sum + remaining;
  }, 0);

  return profileCredits + purchasedCredits;
};

export async function POST(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request, {
      requireSuperAdmin: true,
    });
    if (!guard.ok) {
      return guard.response;
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "admin.system_tools",
      userId: guard.userId,
      userLimit: 20,
      ipLimit: 80,
      windowSeconds: 60,
      errorMessage: "Too many system tool actions. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let body: Body;
    try {
      body = (await request.json()) as Body;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const action = asString(body.action);
    const userId = asString(body.user_id);
    const planId = asString(body.plan_id);
    const packId = asString(body.pack_id);
    const eventId = asString(body.event_id);
    const adminClient = getSupabaseAdminClient();

    if (action === "simulate_stripe_renewal") {
      if (!userId || !planId) {
        return NextResponse.json(
          { error: "`user_id` and `plan_id` are required." },
          { status: 400 }
        );
      }

      await applyPlanMonthlyCredits(userId, planId, {
        operation: "credit_grant",
        reason: "simulated_renewal",
        source: "admin.system_tools",
        metadata: {
          actor_admin_user_id: guard.userId,
        },
        strict: true,
      });

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: action ?? "simulate_stripe_renewal",
        targetUserId: userId,
        metadata: { plan_id: planId },
        request,
      });

      return NextResponse.json({ ok: true, action });
    }

    if (action === "simulate_credit_purchase") {
      if (!userId || !packId) {
        return NextResponse.json(
          { error: "`user_id` and `pack_id` are required." },
          { status: 400 }
        );
      }

      const result = await grantCreditPackPurchase(userId, packId, {
        operation: "credit_grant",
        reason: "simulated_credit_purchase",
        source: "admin.system_tools",
        metadata: {
          actor_admin_user_id: guard.userId,
        },
        strict: true,
      });

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: action ?? "simulate_credit_purchase",
        targetUserId: userId,
        metadata: {
          pack_id: packId,
          purchase_id: result.purchaseId,
          credits_granted: result.creditsGranted,
        },
        request,
      });

      return NextResponse.json({ ok: true, action, result });
    }

    if (action === "force_webhook_reprocessing") {
      if (!eventId) {
        return NextResponse.json({ error: "`event_id` is required." }, { status: 400 });
      }

      const { error } = await adminClient
        .from("stripe_webhook_events")
        .update({
          status: "failed",
          last_error: "Admin requested reprocessing.",
          updated_at: new Date().toISOString(),
        })
        .eq("event_id", eventId);
      if (error) throw error;

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: action ?? "force_webhook_reprocessing",
        metadata: { event_id: eventId },
        request,
      });

      return NextResponse.json({ ok: true, action, event_id: eventId });
    }

    if (action === "force_ledger_reconciliation") {
      if (!userId) {
        return NextResponse.json({ error: "`user_id` is required." }, { status: 400 });
      }

      const before = await getUserTotalCredits(userId);
      const { data: latestLedgerRow, error: latestLedgerError } = await adminClient
        .from("credit_ledger")
        .select("balance_after")
        .eq("user_id", userId)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestLedgerError) throw latestLedgerError;

      const target = latestLedgerRow && typeof latestLedgerRow.balance_after === "number"
        ? Math.max(0, Math.floor(latestLedgerRow.balance_after))
        : before;

      const { data: purchases } = await adminClient
        .from("user_credit_purchases")
        .select("credits_remaining, expires_at")
        .eq("user_id", userId)
        .gt("credits_remaining", 0);

      const nowMs = Date.now();
      const purchasedCredits = ((purchases as Array<{
        credits_remaining: number | null;
        expires_at: string | null;
      }> | null) ?? []).reduce((sum, row) => {
        const remaining =
          typeof row.credits_remaining === "number" && row.credits_remaining > 0
            ? Math.floor(row.credits_remaining)
            : 0;
        if (remaining <= 0) return sum;
        const expiresAtMs = row.expires_at ? Date.parse(row.expires_at) : Number.NaN;
        if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) return sum;
        return sum + remaining;
      }, 0);

      const nextProfileCredits = Math.max(target - purchasedCredits, 0);
      const { error: profileError } = await adminClient
        .from("profiles")
        .update({ credits: nextProfileCredits })
        .eq("id", userId);
      if (profileError) throw profileError;

      const after = await getUserTotalCredits(userId);
      const delta = after - before;

      if (delta !== 0) {
        const { error: ledgerError } = await adminClient.rpc("insert_credit_ledger_entry", {
          p_user_id: userId,
          p_operation: "manual_adjustment",
          p_reason: "forced_ledger_reconciliation",
          p_source: "admin.system_tools",
          p_credits_delta: delta,
          p_balance_before: before,
          p_balance_after: after,
          p_metadata: {
            actor_admin_user_id: guard.userId,
          },
        });
        if (ledgerError) throw ledgerError;
      }

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: action ?? "force_ledger_reconciliation",
        targetUserId: userId,
        payloadBefore: { total_credits: before },
        payloadAfter: { total_credits: after },
        metadata: { before, after },
        request,
      });

      return NextResponse.json({ ok: true, action, before, after });
    }

    return NextResponse.json({ error: "Unsupported system tool action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to execute system tool.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
