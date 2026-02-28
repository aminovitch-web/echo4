import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getAdminSessionModeForUser } from "@/lib/server/admin";
import { ensureUserBootstrap } from "@/lib/server/billing";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getStripeClient } from "@/lib/server/stripe";

export const runtime = "nodejs";

type CheckoutBody = {
  pack_id?: unknown;
};

type CreditPackRow = {
  id: string;
  name: string | null;
  credits: number | null;
  price_cents: number | null;
  currency: string | null;
  active: boolean | null;
  expires_after_days: number | null;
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
      scope: "billing.credits_checkout",
      userId: user.id,
      userLimit: 8,
      ipLimit: 40,
      windowSeconds: 60,
      errorMessage: "Too many credit checkout attempts. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const adminMode = await getAdminSessionModeForUser(request, user.id).catch(() => null);
    if (adminMode === "unlimited") {
      return NextResponse.json(
        { error: "Super admin unlimited mode is active. Credit checkout is disabled." },
        { status: 409 }
      );
    }

    let body: CheckoutBody;
    try {
      body = (await request.json()) as CheckoutBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const packId = typeof body.pack_id === "string" ? body.pack_id.trim() : "";
    if (!packId) {
      return NextResponse.json({ error: "Field `pack_id` is required." }, { status: 400 });
    }

    await ensureUserBootstrap(user.id, user.email ?? null);

    const adminClient = getSupabaseAdminClient();
    const { data: packData, error: packError } = await adminClient
      .from("credit_packs_store")
      .select("id, name, credits, price_cents, currency, active, expires_after_days")
      .eq("id", packId)
      .eq("active", true)
      .maybeSingle();

    if (packError) {
      return NextResponse.json({ error: packError.message }, { status: 500 });
    }

    const pack = (packData as CreditPackRow | null) ?? null;
    if (!pack) {
      return NextResponse.json({ error: "Credit pack not found." }, { status: 404 });
    }

    if (
      typeof pack.credits !== "number" ||
      !Number.isFinite(pack.credits) ||
      pack.credits <= 0 ||
      typeof pack.price_cents !== "number" ||
      !Number.isFinite(pack.price_cents) ||
      pack.price_cents < 0
    ) {
      return NextResponse.json({ error: "Credit pack is misconfigured." }, { status: 400 });
    }

    const currency =
      typeof pack.currency === "string" && pack.currency.trim().length > 0
        ? pack.currency.trim().toLowerCase()
        : "eur";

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

    const packName =
      typeof pack.name === "string" && pack.name.trim().length > 0
        ? pack.name.trim()
        : "Credit Pack";
    const expiresAfterDays =
      typeof pack.expires_after_days === "number" && pack.expires_after_days > 0
        ? Math.floor(pack.expires_after_days)
        : 365;

    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: user.id,
      customer_email: user.email ?? undefined,
      allow_promotion_codes: true,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency,
            unit_amount: Math.floor(pack.price_cents),
            product_data: {
              name: packName,
              description: `${Math.floor(pack.credits)} credits (valid for ${expiresAfterDays} days)`,
            },
          },
        },
      ],
      success_url: `${baseUrl}/chat?credits=success`,
      cancel_url: `${baseUrl}/pricing`,
      metadata: {
        checkout_type: "credit_pack",
        user_id: user.id,
        pack_id: pack.id,
      },
      payment_intent_data: {
        metadata: {
          checkout_type: "credit_pack",
          user_id: user.id,
          pack_id: pack.id,
        },
      },
    });

    if (!session.url) {
      return NextResponse.json({ error: "Failed to create checkout session." }, { status: 500 });
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create checkout session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
