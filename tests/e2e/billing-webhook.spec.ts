import Stripe from "stripe";
import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  adminClient,
  createConfirmedUser,
  deleteUserById,
  getAnyActiveCreditPackId,
  getWebhookEventStatus,
  setStripeProcessingEnabled,
  signInWithPassword,
} from "./helpers/supabase";

test.describe("Billing and webhook critical flows", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  const getCheckoutReadyPlanId = async () => {
    const { data, error } = await adminClient
      .from("subscription_plans")
      .select("id, stripe_price_id")
      .eq("active", true)
      .not("stripe_price_id", "is", null)
      .limit(25);

    if (error) {
      throw error;
    }

    const stripe = new Stripe(e2eEnv.stripeSecretKey);
    for (const row of data ?? []) {
      const planId = typeof row.id === "string" ? row.id : null;
      const stripePriceId =
        typeof row.stripe_price_id === "string" ? row.stripe_price_id : null;
      if (!planId || !stripePriceId) {
        continue;
      }

      try {
        const price = await stripe.prices.retrieve(stripePriceId);
        if (typeof price?.id === "string" && price.id.length > 0) {
          return planId;
        }
      } catch {
        // Ignore invalid Stripe prices for the currently configured key.
      }
    }

    return null;
  };

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("subscription and credit checkout endpoints create Stripe checkout URLs", async ({
    request,
  }) => {
    const user = await createConfirmedUser({
      metadata: {
        scenario: "billing-checkout",
      },
    });
    cleanupUserIds.add(user.id);

    const { accessToken } = await signInWithPassword(user.email, user.password);
    const stripePlanId = await getCheckoutReadyPlanId();
    const creditPackId = await getAnyActiveCreditPackId();

    test.skip(!stripePlanId, "No active subscription plan has a valid Stripe price for this key.");
    test.skip(!creditPackId, "No active credit pack found.");

    const subscriptionRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        plan_id: stripePlanId,
      },
    });
    expect(subscriptionRes.ok()).toBeTruthy();

    const subscriptionPayload = (await subscriptionRes.json()) as {
      url?: string;
      error?: string;
    };
    expect(typeof subscriptionPayload.url).toBe("string");
    expect(subscriptionPayload.url ?? "").toContain("checkout.stripe.com");

    const creditRes = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        pack_id: creditPackId,
      },
    });
    expect(creditRes.ok()).toBeTruthy();

    const creditPayload = (await creditRes.json()) as {
      url?: string;
      error?: string;
    };
    expect(typeof creditPayload.url).toBe("string");
    expect(creditPayload.url ?? "").toContain("checkout.stripe.com");

  });

  test("webhook endpoint accepts signed events and handles idempotent replay", async ({
    request,
  }) => {
    await setStripeProcessingEnabled(true);

    const stripe = new Stripe(e2eEnv.stripeSecretKey);
    const eventId = `evt_e2e_${Date.now()}`;
    const eventPayload = JSON.stringify({
      id: eventId,
      object: "event",
      api_version: "2026-01-28.clover",
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "obj_e2e_1",
        },
      },
      livemode: false,
      pending_webhooks: 1,
      request: {
        id: null,
        idempotency_key: null,
      },
      type: "charge.succeeded",
    });

    const signatureHeader = stripe.webhooks.generateTestHeaderString({
      payload: eventPayload,
      secret: e2eEnv.stripeWebhookSecret,
    });

    const firstRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": signatureHeader,
      },
      data: eventPayload,
    });
    expect(firstRes.ok()).toBeTruthy();

    const firstPayload = (await firstRes.json()) as {
      received?: boolean;
      duplicate?: boolean;
      error?: string;
    };
    expect(firstPayload.received).toBe(true);

    const persistedStatus = await getWebhookEventStatus(eventId);
    expect(persistedStatus).toBe("processed");

    const replayRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": signatureHeader,
      },
      data: eventPayload,
    });
    expect(replayRes.ok()).toBeTruthy();

    const replayPayload = (await replayRes.json()) as {
      received?: boolean;
      duplicate?: boolean;
      error?: string;
    };
    expect(replayPayload.duplicate).toBe(true);
  });
});
