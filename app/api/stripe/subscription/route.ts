import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getStripeClient } from "@/lib/server/stripe";

export const runtime = "nodejs";

const ACTIVE_SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due"] as const;

type SubscriptionRow = {
  id: string;
  stripe_subscription_id: string | null;
  status: string | null;
  cancel_at_period_end?: boolean | null;
  current_period_start: string | null;
  current_period_end: string | null;
};

const isStripeMissingSubscriptionError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    type?: string;
    code?: string;
    message?: string;
    raw?: {
      code?: string;
      message?: string;
      param?: string;
    };
  };

  const message = (maybeError.message ?? maybeError.raw?.message ?? "").toLowerCase();
  const code = (maybeError.code ?? maybeError.raw?.code ?? "").toLowerCase();

  return (
    code === "resource_missing" &&
    message.includes("no such subscription")
  );
};

const markSubscriptionRowAsCanceled = async (userId: string, rowId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient
    .from("user_subscriptions")
    .update({
      status: "canceled",
      cancel_at_period_end: false,
    })
    .eq("id", rowId)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
};

const toIsoFromUnix = (value: number | null | undefined) => {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return null;
  }

  return new Date(value * 1000).toISOString();
};

const getSubscriptionPeriod = (subscription: Stripe.Subscription) => {
  const firstItem = subscription.items.data[0];
  return {
    currentPeriodStart: toIsoFromUnix(firstItem?.current_period_start),
    currentPeriodEnd: toIsoFromUnix(firstItem?.current_period_end),
  };
};

const getLatestActiveSubscriptionRow = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("user_subscriptions")
    .select("id, stripe_subscription_id, status, current_period_start, current_period_end")
    .eq("user_id", userId)
    .in("status", [...ACTIVE_SUBSCRIPTION_STATUSES])
    .order("current_period_end", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (data as SubscriptionRow | null) ?? null;
};

const serializeStripeState = (subscription: Stripe.Subscription) => {
  const period = getSubscriptionPeriod(subscription);

  return {
    stripe_subscription_id: subscription.id,
    status: subscription.status,
    cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
    can_resume:
      Boolean(subscription.cancel_at_period_end) &&
      subscription.status !== "canceled" &&
      subscription.status !== "incomplete_expired",
    current_period_start: period.currentPeriodStart,
    current_period_end: period.currentPeriodEnd,
  };
};

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const row = await getLatestActiveSubscriptionRow(user.id);
    if (!row?.stripe_subscription_id) {
      return NextResponse.json({ subscription: null });
    }

    const stripe = getStripeClient();
    let subscription: Stripe.Subscription;

    try {
      subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
    } catch (error) {
      if (!isStripeMissingSubscriptionError(error)) {
        throw error;
      }

      await markSubscriptionRowAsCanceled(user.id, row.id);
      return NextResponse.json({ subscription: null });
    }

    return NextResponse.json({
      subscription: serializeStripeState(subscription),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load subscription.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "billing.subscription.cancel",
      userId: user.id,
      userLimit: 6,
      ipLimit: 30,
      windowSeconds: 60,
      errorMessage: "Too many subscription actions. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const row = await getLatestActiveSubscriptionRow(user.id);
    if (!row?.stripe_subscription_id) {
      return NextResponse.json(
        { error: "No active subscription to cancel." },
        { status: 404 }
      );
    }

    const stripe = getStripeClient();
    let existing: Stripe.Subscription;

    try {
      existing = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
    } catch (error) {
      if (!isStripeMissingSubscriptionError(error)) {
        throw error;
      }

      await markSubscriptionRowAsCanceled(user.id, row.id);
      return NextResponse.json(
        { error: "No active subscription to cancel." },
        { status: 404 }
      );
    }

    const updated =
      existing.cancel_at_period_end
        ? existing
        : await stripe.subscriptions.update(row.stripe_subscription_id, {
            cancel_at_period_end: true,
          });

    const period = getSubscriptionPeriod(updated);
    const adminClient = getSupabaseAdminClient();

    const { error: updateError } = await adminClient
      .from("user_subscriptions")
      .update({
        status: updated.status,
        cancel_at_period_end: Boolean(updated.cancel_at_period_end),
        current_period_start: period.currentPeriodStart,
        current_period_end: period.currentPeriodEnd,
      })
      .eq("id", row.id)
      .eq("user_id", user.id);

    if (updateError) {
      throw updateError;
    }

    return NextResponse.json({
      subscription: serializeStripeState(updated),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to cancel subscription.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "billing.subscription.resume",
      userId: user.id,
      userLimit: 6,
      ipLimit: 30,
      windowSeconds: 60,
      errorMessage: "Too many subscription actions. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const row = await getLatestActiveSubscriptionRow(user.id);
    if (!row?.stripe_subscription_id) {
      return NextResponse.json(
        { error: "No active subscription to resume." },
        { status: 404 }
      );
    }

    const stripe = getStripeClient();
    let existing: Stripe.Subscription;

    try {
      existing = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
    } catch (error) {
      if (!isStripeMissingSubscriptionError(error)) {
        throw error;
      }

      await markSubscriptionRowAsCanceled(user.id, row.id);
      return NextResponse.json(
        { error: "No active subscription to resume." },
        { status: 404 }
      );
    }

    if (!existing.cancel_at_period_end) {
      return NextResponse.json({
        subscription: serializeStripeState(existing),
      });
    }

    if (existing.status === "canceled" || existing.status === "incomplete_expired") {
      return NextResponse.json(
        { error: "This subscription can no longer be resumed." },
        { status: 409 }
      );
    }

    const updated = await stripe.subscriptions.update(row.stripe_subscription_id, {
      cancel_at_period_end: false,
    });
    const period = getSubscriptionPeriod(updated);
    const adminClient = getSupabaseAdminClient();

    const { error: updateError } = await adminClient
      .from("user_subscriptions")
      .update({
        status: updated.status,
        cancel_at_period_end: Boolean(updated.cancel_at_period_end),
        current_period_start: period.currentPeriodStart,
        current_period_end: period.currentPeriodEnd,
      })
      .eq("id", row.id)
      .eq("user_id", user.id);

    if (updateError) {
      throw updateError;
    }

    return NextResponse.json({
      subscription: serializeStripeState(updated),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to resume subscription.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
