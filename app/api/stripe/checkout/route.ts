import { NextResponse } from "next/server";
import Stripe from "stripe";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import {
  ACTIVE_SUBSCRIPTION_STATUSES,
  ensureUserBootstrap,
} from "@/lib/server/billing";
import { ensureStripeCustomer, isStripeMissingCustomerError } from "@/lib/server/stripe-customers";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getStripeClient } from "@/lib/server/stripe";

export const runtime = "nodejs";

type CheckoutBody = {
  plan_id?: unknown;
};

type PlanRow = {
  id: string;
  display_name: string | null;
  stripe_price_id: string | null;
  active: boolean | null;
};

type ActiveSubscriptionRow = {
  plan_id: string | null;
  status: string | null;
};

const DEV_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
];

const toOrigin = (value: string | null | undefined) => {
  if (!value) {
    return null;
  }

  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

const getAllowedCheckoutOrigins = () => {
  const configuredValues = [
    process.env.CHECKOUT_ALLOWED_ORIGINS ?? "",
    process.env.NEXT_PUBLIC_APP_URL ?? "",
    process.env.APP_URL ?? "",
  ]
    .join(",")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const allowedOrigins = new Set<string>();

  for (const value of configuredValues) {
    const origin = toOrigin(value);
    if (origin) {
      allowedOrigins.add(origin);
    }
  }

  if (process.env.NODE_ENV !== "production") {
    for (const origin of DEV_ALLOWED_ORIGINS) {
      allowedOrigins.add(origin);
    }
  }

  return allowedOrigins;
};

const resolveTrustedCheckoutBaseUrl = (request: Request) => {
  const allowedOrigins = getAllowedCheckoutOrigins();
  const requestOrigin = toOrigin(request.headers.get("origin"));

  if (requestOrigin && allowedOrigins.has(requestOrigin)) {
    return requestOrigin;
  }

  const fallbackOrigin = toOrigin(
    process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? null
  );
  if (fallbackOrigin && allowedOrigins.has(fallbackOrigin)) {
    return fallbackOrigin;
  }

  return null;
};

export async function POST(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "billing.subscription_checkout",
      userId: user.id,
      userLimit: 6,
      ipLimit: 30,
      windowSeconds: 60,
      errorMessage: "Too many subscription checkout attempts. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const adminMode = await getAdminSessionModeForUser(request, user.id).catch(() => null);
    if (adminMode === "unlimited") {
      return NextResponse.json(
        { error: "Super admin unlimited mode is active. Subscription checkout is disabled." },
        { status: 409 }
      );
    }

    let body: CheckoutBody;

    try {
      body = (await request.json()) as CheckoutBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const planId = typeof body.plan_id === "string" ? body.plan_id.trim() : "";

    if (!planId) {
      return NextResponse.json({ error: "Field `plan_id` is required." }, { status: 400 });
    }

    const adminClient = getSupabaseAdminClient();

    const { data: planData, error: planError } = await adminClient
      .from("subscription_plans")
      .select("id, display_name, stripe_price_id, active")
      .eq("id", planId)
      .eq("active", true)
      .maybeSingle();

    if (planError) {
      return NextResponse.json({ error: planError.message }, { status: 500 });
    }

    const plan = (planData as PlanRow | null) ?? null;

    if (!plan) {
      return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    }

    if (!plan.stripe_price_id) {
      return NextResponse.json(
        { error: "Selected plan is not linked to Stripe." },
        { status: 400 }
      );
    }

    const { data: activeSubscriptionData, error: activeSubscriptionError } = await adminClient
      .from("user_subscriptions")
      .select("plan_id, status")
      .eq("user_id", user.id)
      .in("status", [...ACTIVE_SUBSCRIPTION_STATUSES])
      .order("current_period_end", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (activeSubscriptionError) {
      return NextResponse.json({ error: activeSubscriptionError.message }, { status: 500 });
    }

    const activeSubscription =
      (activeSubscriptionData as ActiveSubscriptionRow | null) ?? null;

    if (activeSubscription?.plan_id) {
      const samePlan = activeSubscription.plan_id === plan.id;
      const normalizedStatus = (activeSubscription.status ?? "").toLowerCase();
      const isPastDue = normalizedStatus === "past_due";
      return NextResponse.json(
        {
          error: samePlan
            ? isPastDue
              ? "You already have this plan, but payment is pending. Update your payment method in Billing."
              : "You already have this active plan. If credits are exhausted, buy a credit pack or wait for renewal."
            : "You already have an active plan. Use upgrade or downgrade flow instead.",
          active_plan_id: activeSubscription.plan_id,
          active_plan_status: activeSubscription.status ?? null,
        },
        { status: 409 }
      );
    }

    await ensureUserBootstrap(user.id, user.email ?? null);

    const { data: previousSubscriptionRow } = await adminClient
      .from("user_subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", user.id)
      .not("stripe_customer_id", "is", null)
      .order("current_period_end", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    const stripe = getStripeClient();

    const previousStripeCustomerId =
      previousSubscriptionRow && typeof previousSubscriptionRow.stripe_customer_id === "string"
        ? previousSubscriptionRow.stripe_customer_id
        : null;

    const stripeCustomerId = await ensureStripeCustomer({
      stripe,
      userId: user.id,
      email: user.email ?? null,
      candidateCustomerId: previousStripeCustomerId,
    });

    const baseUrl = resolveTrustedCheckoutBaseUrl(request);
    if (!baseUrl) {
      return NextResponse.json(
        {
          error:
            "Untrusted checkout origin. Configure NEXT_PUBLIC_APP_URL and CHECKOUT_ALLOWED_ORIGINS.",
        },
        { status: 400 }
      );
    }

    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: stripeCustomerId,
        client_reference_id: user.id,
        payment_method_collection: "always",
        allow_promotion_codes: true,
        line_items: [
          {
            price: plan.stripe_price_id,
            quantity: 1,
          },
        ],
        success_url: `${baseUrl}/chat?checkout=success`,
        cancel_url: `${baseUrl}/pricing`,
        metadata: {
          user_id: user.id,
          plan_id: plan.id,
        },
        subscription_data: {
          metadata: {
            user_id: user.id,
            plan_id: plan.id,
          },
        },
      });
    } catch (stripeCheckoutError) {
      if (stripeCheckoutError instanceof Stripe.errors.StripeInvalidRequestError) {
        const message = stripeCheckoutError.message ?? "";
        if (isStripeMissingCustomerError(stripeCheckoutError)) {
          const refreshedCustomerId = await ensureStripeCustomer({
            stripe,
            userId: user.id,
            email: user.email ?? null,
            candidateCustomerId: stripeCustomerId,
          });

          session = await stripe.checkout.sessions.create({
            mode: "subscription",
            customer: refreshedCustomerId,
            client_reference_id: user.id,
            payment_method_collection: "always",
            allow_promotion_codes: true,
            line_items: [
              {
                price: plan.stripe_price_id,
                quantity: 1,
              },
            ],
            success_url: `${baseUrl}/chat?checkout=success`,
            cancel_url: `${baseUrl}/pricing`,
            metadata: {
              user_id: user.id,
              plan_id: plan.id,
            },
            subscription_data: {
              metadata: {
                user_id: user.id,
                plan_id: plan.id,
              },
            },
          });
        }

        if (session) {
          return NextResponse.json({ url: session.url });
        }

        if (message.toLowerCase().includes("no such price")) {
          return NextResponse.json(
            {
              error:
                "Stripe price introuvable pour ce plan. Verifie stripe_price_id et le mode test/live de STRIPE_SECRET_KEY.",
            },
            { status: 400 }
          );
        }
      }

      throw stripeCheckoutError;
    }

    if (!session.url) {
      return NextResponse.json(
        { error: "Failed to create checkout session." },
        { status: 500 }
      );
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create checkout session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
