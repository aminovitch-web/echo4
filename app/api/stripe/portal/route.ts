import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import {
  clearStripeCustomerIdForUser,
  isStripeMissingCustomerError,
} from "@/lib/server/stripe-customers";
import { getStripeClient } from "@/lib/server/stripe";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type StripeCustomerRow = {
  stripe_customer_id: string | null;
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

const getAllowedPortalOrigins = () => {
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

const resolveTrustedPortalBaseUrl = (request: Request) => {
  const allowedOrigins = getAllowedPortalOrigins();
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

const getLatestStripeCustomerId = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("user_subscriptions")
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .not("stripe_customer_id", "is", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  const row = (data as StripeCustomerRow | null) ?? null;
  return typeof row?.stripe_customer_id === "string" && row.stripe_customer_id.trim().length > 0
    ? row.stripe_customer_id
    : null;
};

export async function POST(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "billing.portal",
      userId: user.id,
      userLimit: 12,
      ipLimit: 60,
      windowSeconds: 60,
      errorMessage: "Too many billing portal attempts. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const stripeCustomerId = await getLatestStripeCustomerId(user.id);
    if (!stripeCustomerId) {
      return NextResponse.json(
        {
          error:
            "No Stripe billing profile found yet for this account. Complete a subscription checkout first.",
        },
        { status: 404 }
      );
    }

    const baseUrl = resolveTrustedPortalBaseUrl(request);
    if (!baseUrl) {
      return NextResponse.json(
        {
          error:
            "Untrusted portal origin. Configure NEXT_PUBLIC_APP_URL and CHECKOUT_ALLOWED_ORIGINS.",
        },
        { status: 400 }
      );
    }

    const stripe = getStripeClient();
    let portalSession;
    try {
      portalSession = await stripe.billingPortal.sessions.create({
        customer: stripeCustomerId,
        return_url: `${baseUrl}/chat?settings=account`,
      });
    } catch (error) {
      if (!isStripeMissingCustomerError(error)) {
        throw error;
      }

      await clearStripeCustomerIdForUser(user.id, stripeCustomerId);
      return NextResponse.json(
        {
          error:
            "No Stripe billing profile found yet for this account. Complete a subscription checkout first.",
        },
        { status: 404 }
      );
    }

    if (!portalSession.url) {
      return NextResponse.json(
        { error: "Failed to create billing portal session." },
        { status: 500 }
      );
    }

    return NextResponse.json({ url: portalSession.url });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create billing portal session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
