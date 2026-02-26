import { NextResponse } from "next/server";
import {
  logAdminAction,
  logSecurityEvent,
  requireAdminFromSessionCookie,
} from "@/lib/server/admin";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type ActionBody = {
  action?: unknown;
  amount?: unknown;
  reason?: unknown;
  credits_locked?: unknown;
  daily_credit_cap?: unknown;
  manual_override_limit?: unknown;
  plan_id?: unknown;
  override_expires_at?: unknown;
};

const SUPER_ADMIN_ONLY_ACTIONS = new Set([
  "suspend_user",
  "ban_user",
  "soft_delete_user",
  "force_balance_recalculation",
  "update_credit_lock",
  "set_plan_override",
  "force_logout_all_sessions",
  "invalidate_refresh_tokens",
  "trigger_password_reset",
]);

const toPositiveInt = (value: unknown) => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : null;
};

const toOptionalReason = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const toOptionalBoolean = (value: unknown) =>
  typeof value === "boolean" ? value : null;

const toOptionalNullableNonNegativeInt = (value: unknown) => {
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined;
  }
  const normalized = Math.floor(value);
  return normalized >= 0 ? normalized : undefined;
};

const toOptionalDateIso = (value: unknown) => {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }
  const parsed = new Date(value.trim());
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return parsed.toISOString();
};

const getUserTotalCredits = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();

  const [{ data: profile }, { data: purchases }] = await Promise.all([
    adminClient
      .from("profiles")
      .select("credits")
      .eq("id", userId)
      .maybeSingle(),
    adminClient
      .from("user_credit_purchases")
      .select("credits_remaining, expires_at")
      .eq("user_id", userId)
      .gt("credits_remaining", 0),
  ]);

  const profileCredits =
    profile && typeof profile.credits === "number" && profile.credits > 0
      ? profile.credits
      : 0;

  const nowMs = Date.now();
  const purchaseCredits = ((purchases as Array<{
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

  return profileCredits + purchaseCredits;
};

const ensureProfileRow = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient
    .from("profiles")
    .upsert({ id: userId, credits: 0 }, { onConflict: "id" });
  if (error) {
    throw error;
  }
};

const getProfileAdminControls = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("profiles")
    .select(
      "session_version, credits_locked, daily_credit_cap, manual_override_limit, user_plan_override, override_expires_at"
    )
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return {
    session_version:
      data && typeof data.session_version === "number"
        ? Math.max(1, Math.floor(data.session_version))
        : 1,
    credits_locked: data?.credits_locked === true,
    daily_credit_cap:
      data && typeof data.daily_credit_cap === "number"
        ? Math.max(0, Math.floor(data.daily_credit_cap))
        : null,
    manual_override_limit:
      data && typeof data.manual_override_limit === "number"
        ? Math.max(0, Math.floor(data.manual_override_limit))
        : null,
    user_plan_override:
      data && typeof data.user_plan_override === "string"
        ? data.user_plan_override
        : null,
    override_expires_at:
      data && typeof data.override_expires_at === "string"
        ? data.override_expires_at
        : null,
  };
};

const getAppUrl = () =>
  (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

const isLegacyInvalidateSessionsTypeMismatchError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code !== "42883") {
    return false;
  }

  const text = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return (
    text.includes("operator does not exist") &&
    text.includes("character varying = uuid")
  );
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireAdminFromSessionCookie(request);
    if (!guard.ok) {
      return guard.response;
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "admin.user_actions",
      userId: guard.userId,
      userLimit: 40,
      ipLimit: 100,
      windowSeconds: 60,
      errorMessage: "Too many admin user actions. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const { id } = await context.params;
    if (!id || id.trim().length === 0) {
      return NextResponse.json({ error: "User id is required." }, { status: 400 });
    }

    const userId = id.trim();
    let body: ActionBody;
    try {
      body = (await request.json()) as ActionBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const action = typeof body.action === "string" ? body.action.trim() : "";
    if (!action) {
      return NextResponse.json({ error: "Action is required." }, { status: 400 });
    }

    if (SUPER_ADMIN_ONLY_ACTIONS.has(action) && guard.role !== "super_admin") {
      return NextResponse.json(
        { error: "Super admin role required for this action." },
        { status: 403 }
      );
    }

    const amount = toPositiveInt(body.amount);
    const reason = toOptionalReason(body.reason);
    const adminClient = getSupabaseAdminClient();

    if (action === "add_credits") {
      if (!amount) {
        return NextResponse.json({ error: "Amount is required." }, { status: 400 });
      }

      const totalBefore = await getUserTotalCredits(userId);

      await adminClient
        .from("profiles")
        .upsert({ id: userId, credits: 0 }, { onConflict: "id" });

      const { data: profile, error: profileError } = await adminClient
        .from("profiles")
        .select("credits")
        .eq("id", userId)
        .maybeSingle();

      if (profileError) {
        throw profileError;
      }

      const before =
        profile && typeof profile.credits === "number" ? Math.max(0, profile.credits) : 0;
      const next = before + amount;
      const { error: updateError } = await adminClient
        .from("profiles")
        .update({ credits: next })
        .eq("id", userId);
      if (updateError) {
        throw updateError;
      }

      const totalAfter = totalBefore + amount;

      const { error: ledgerError } = await adminClient.rpc("insert_credit_ledger_entry", {
        p_user_id: userId,
        p_operation: "credit_grant",
        p_reason: "manual_adjustment_credit_add",
        p_source: "admin.user_action",
        p_credits_delta: amount,
        p_balance_before: totalBefore,
        p_balance_after: totalAfter,
        p_metadata: {
          admin_user_id: guard.userId,
          reason,
        },
      });
      if (ledgerError) {
        throw ledgerError;
      }

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "add_credits",
        targetUserId: userId,
        payloadBefore: { total_credits: totalBefore },
        payloadAfter: { total_credits: totalAfter },
        metadata: { amount, reason },
        request,
      });

      return NextResponse.json({ ok: true, action, amount, credits_after: totalAfter });
    }

    if (action === "remove_credits") {
      if (!amount) {
        return NextResponse.json({ error: "Amount is required." }, { status: 400 });
      }

      const totalBefore = await getUserTotalCredits(userId);
      const amountToConsume = Math.min(totalBefore, amount);

      if (amountToConsume <= 0) {
        return NextResponse.json({ ok: true, action, amount: 0, credits_after: totalBefore });
      }

      const { data: consumeData, error: consumeError } = await adminClient.rpc(
        "consume_user_credits_fifo_audited",
        {
          p_user_id: userId,
          p_amount: amountToConsume,
          p_operation: "credit_debit",
          p_reason: "manual_adjustment_credit_remove",
          p_source: "admin.user_action",
          p_metadata: {
            admin_user_id: guard.userId,
            reason,
          },
        }
      );
      if (consumeError) {
        throw consumeError;
      }

      const consumeRow = Array.isArray(consumeData)
        ? ((consumeData[0] as { allowed?: boolean | null; credits_remaining?: number | null }) ??
          null)
        : ((consumeData as { allowed?: boolean | null; credits_remaining?: number | null }) ??
          null);

      const creditsAfter =
        consumeRow &&
        consumeRow.allowed === true &&
        typeof consumeRow.credits_remaining === "number"
          ? Math.max(0, Math.floor(consumeRow.credits_remaining))
          : await getUserTotalCredits(userId);

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "remove_credits",
        targetUserId: userId,
        payloadBefore: { total_credits: totalBefore },
        payloadAfter: { total_credits: creditsAfter },
        metadata: {
          amount_requested: amount,
          amount_removed: amountToConsume,
          reason,
        },
        request,
      });

      return NextResponse.json({
        ok: true,
        action,
        amount: amountToConsume,
        credits_after: creditsAfter,
      });
    }

    if (action === "suspend_user" || action === "ban_user") {
      const nextStatus = "banned";
      const { data: beforeState } = await adminClient
        .from("user_admin_state")
        .select("status, banned_reason, soft_deleted_at")
        .eq("user_id", userId)
        .maybeSingle();

      const { error } = await adminClient.from("user_admin_state").upsert(
        {
          user_id: userId,
          status: nextStatus,
          banned_reason: reason,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
      if (error) {
        throw error;
      }

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: action,
        targetUserId: userId,
        payloadBefore: beforeState ?? null,
        payloadAfter: {
          status: nextStatus,
          banned_reason: reason,
        },
        metadata: { reason },
        request,
      });

      return NextResponse.json({ ok: true, action, status: nextStatus });
    }

    if (action === "soft_delete_user") {
      const nowIso = new Date().toISOString();
      const { data: beforeState } = await adminClient
        .from("user_admin_state")
        .select("status, banned_reason, soft_deleted_at")
        .eq("user_id", userId)
        .maybeSingle();

      const { error } = await adminClient.from("user_admin_state").upsert(
        {
          user_id: userId,
          status: "deleted",
          soft_deleted_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "user_id" }
      );
      if (error) {
        throw error;
      }

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "soft_delete_user",
        targetUserId: userId,
        payloadBefore: beforeState ?? null,
        payloadAfter: {
          status: "deleted",
          soft_deleted_at: nowIso,
        },
        metadata: { reason },
        request,
      });

      return NextResponse.json({ ok: true, action, status: "deleted" });
    }

    if (action === "force_balance_recalculation") {
      const totalBefore = await getUserTotalCredits(userId);

      const { data: latestLedgerRow, error: latestLedgerError } = await adminClient
        .from("credit_ledger")
        .select("balance_after")
        .eq("user_id", userId)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestLedgerError) {
        throw latestLedgerError;
      }

      const latestLedgerBalance =
        latestLedgerRow && typeof latestLedgerRow.balance_after === "number"
          ? Math.max(0, Math.floor(latestLedgerRow.balance_after))
          : totalBefore;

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
        if (remaining <= 0) {
          return sum;
        }

        const expiresAtMs = row.expires_at ? Date.parse(row.expires_at) : Number.NaN;
        if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
          return sum;
        }
        return sum + remaining;
      }, 0);

      const nextProfileCredits = Math.max(latestLedgerBalance - purchasedCredits, 0);
      await adminClient
        .from("profiles")
        .upsert({ id: userId, credits: 0 }, { onConflict: "id" });

      const { error: profileError } = await adminClient
        .from("profiles")
        .update({ credits: nextProfileCredits })
        .eq("id", userId);
      if (profileError) {
        throw profileError;
      }

      const totalAfter = await getUserTotalCredits(userId);
      const delta = totalAfter - totalBefore;

      if (delta !== 0) {
        const { error: ledgerError } = await adminClient.rpc("insert_credit_ledger_entry", {
          p_user_id: userId,
          p_operation: "manual_adjustment",
          p_reason: "manual_balance_recalculation",
          p_source: "admin.user_action",
          p_credits_delta: delta,
          p_balance_before: totalBefore,
          p_balance_after: totalAfter,
          p_metadata: {
            admin_user_id: guard.userId,
            reason,
          },
        });
        if (ledgerError) {
          throw ledgerError;
        }
      }

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "force_balance_recalculation",
        targetUserId: userId,
        payloadBefore: { total_credits: totalBefore },
        payloadAfter: { total_credits: totalAfter },
        metadata: { reason },
        request,
      });

      return NextResponse.json({
        ok: true,
        action,
        total_before: totalBefore,
        total_after: totalAfter,
      });
    }

    if (action === "update_credit_lock") {
      await ensureProfileRow(userId);

      const creditsLocked = toOptionalBoolean(body.credits_locked);
      const dailyCreditCap = toOptionalNullableNonNegativeInt(body.daily_credit_cap);
      const manualOverrideLimit = toOptionalNullableNonNegativeInt(body.manual_override_limit);

      if (creditsLocked === null && dailyCreditCap === undefined && manualOverrideLimit === undefined) {
        return NextResponse.json(
          {
            error:
              "Provide at least one of `credits_locked`, `daily_credit_cap`, or `manual_override_limit`.",
          },
          { status: 400 }
        );
      }

      const before = await getProfileAdminControls(userId);
      const updatePayload: Record<string, unknown> = {};

      if (creditsLocked !== null) {
        updatePayload.credits_locked = creditsLocked;
      }
      if (dailyCreditCap !== undefined) {
        updatePayload.daily_credit_cap = dailyCreditCap;
      }
      if (manualOverrideLimit !== undefined) {
        updatePayload.manual_override_limit = manualOverrideLimit;
      }

      const { error } = await adminClient
        .from("profiles")
        .update(updatePayload)
        .eq("id", userId);
      if (error) {
        throw error;
      }

      const after = await getProfileAdminControls(userId);

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "update_credit_lock",
        targetUserId: userId,
        payloadBefore: before,
        payloadAfter: after,
        metadata: { reason },
        request,
      });

      return NextResponse.json({ ok: true, action, controls: after });
    }

    if (action === "set_plan_override") {
      await ensureProfileRow(userId);

      const incomingPlanId =
        typeof body.plan_id === "string" && body.plan_id.trim().length > 0
          ? body.plan_id.trim()
          : null;
      const incomingExpiry = toOptionalDateIso(body.override_expires_at);

      if (incomingExpiry === undefined) {
        return NextResponse.json(
          { error: "`override_expires_at` must be a valid ISO date or null." },
          { status: 400 }
        );
      }

      if (incomingPlanId) {
        const { data: planRow, error: planError } = await adminClient
          .from("subscription_plans")
          .select("id")
          .eq("id", incomingPlanId)
          .maybeSingle();
        if (planError) {
          throw planError;
        }
        if (!planRow?.id) {
          return NextResponse.json({ error: "Invalid plan_id." }, { status: 400 });
        }
      }

      const before = await getProfileAdminControls(userId);
      const { error } = await adminClient
        .from("profiles")
        .update({
          user_plan_override: incomingPlanId,
          override_expires_at: incomingPlanId ? incomingExpiry : null,
        })
        .eq("id", userId);
      if (error) {
        throw error;
      }

      const after = await getProfileAdminControls(userId);

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "set_plan_override",
        targetUserId: userId,
        payloadBefore: before,
        payloadAfter: after,
        metadata: { reason },
        request,
      });

      return NextResponse.json({ ok: true, action, override: after });
    }

    if (action === "force_logout_all_sessions" || action === "invalidate_refresh_tokens") {
      await ensureProfileRow(userId);

      const before = await getProfileAdminControls(userId);
      const nextSessionVersion = Math.max(1, before.session_version) + 1;

      const { error: profileError } = await adminClient
        .from("profiles")
        .update({ session_version: nextSessionVersion })
        .eq("id", userId);
      if (profileError) {
        throw profileError;
      }

      const { data: authUserResult, error: authUserError } =
        await adminClient.auth.admin.getUserById(userId);
      if (authUserError) {
        throw authUserError;
      }

      const appMetadata =
        authUserResult.user?.app_metadata &&
        typeof authUserResult.user.app_metadata === "object"
          ? (authUserResult.user.app_metadata as Record<string, unknown>)
          : {};

      const { error: updateUserError } = await adminClient.auth.admin.updateUserById(userId, {
        app_metadata: {
          ...appMetadata,
          session_version: nextSessionVersion,
        },
      });
      if (updateUserError) {
        throw updateUserError;
      }

      const { error: invalidateSessionsError } = await adminClient.rpc(
        "invalidate_user_auth_sessions",
        {
          p_user_id: userId,
        }
      );
      const skippedAuthTableInvalidation = Boolean(
        invalidateSessionsError &&
          isLegacyInvalidateSessionsTypeMismatchError(invalidateSessionsError)
      );

      if (invalidateSessionsError && !skippedAuthTableInvalidation) {
        throw invalidateSessionsError;
      }

      await logSecurityEvent({
        eventType: "admin_forced_logout",
        userId,
        request,
        metadata: {
          admin_user_id: guard.userId,
          action,
        },
      });

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: action,
        targetUserId: userId,
        payloadBefore: { session_version: before.session_version },
        payloadAfter: { session_version: nextSessionVersion },
        metadata: {
          reason,
          auth_table_invalidation_skipped: skippedAuthTableInvalidation,
        },
        request,
      });

      return NextResponse.json({
        ok: true,
        action,
        session_version: nextSessionVersion,
        auth_table_invalidation_skipped: skippedAuthTableInvalidation,
      });
    }

    if (action === "trigger_password_reset") {
      const { data: userResult, error: userError } = await adminClient.auth.admin.getUserById(
        userId
      );
      if (userError) {
        throw userError;
      }
      const userEmail = userResult.user?.email ?? null;
      if (!userEmail) {
        return NextResponse.json({ error: "User email not found." }, { status: 404 });
      }

      const { error: resetError } = await adminClient.auth.resetPasswordForEmail(userEmail, {
        redirectTo: `${getAppUrl()}/reset-password`,
      });
      if (resetError) {
        throw resetError;
      }

      await logAdminAction({
        adminUserId: guard.userId,
        adminEmail: guard.email,
        adminRole: guard.role,
        actionType: "trigger_password_reset",
        targetUserId: userId,
        metadata: {
          reason,
          email: userEmail,
        },
        request,
      });

      return NextResponse.json({
        ok: true,
        action,
        email: userEmail,
      });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    const maybeError =
      error && typeof error === "object"
        ? (error as { message?: string; details?: string | null; code?: string | null })
        : null;
    const message =
      error instanceof Error
        ? error.message
        : maybeError?.message ??
          maybeError?.details ??
          "Failed to execute admin action.";
    return NextResponse.json(
      {
        error: message,
        code: maybeError?.code ?? null,
        details: maybeError?.details ?? null,
      },
      { status: 500 }
    );
  }
}
