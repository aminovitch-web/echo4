import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  adminClient,
  createConfirmedUser,
  deleteUserById,
  ensureSuperAdminRole,
  getAnyActiveCreditPackId,
  getAnyActiveStripePlanId,
  setStripeProcessingEnabled,
  signInWithPassword,
} from "./helpers/supabase";

type SubscriptionPlanRow = {
  id: string;
  display_name?: string | null;
  monthly_credits?: number | null;
  price_cents?: number | null;
  currency?: string | null;
  active?: boolean | null;
  stripe_price_id?: string | null;
};

const isoInDays = (days: number) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

const buildWebhookPayload = (eventId: string, type = "charge.succeeded") =>
  JSON.stringify({
    id: eventId,
    object: "event",
    api_version: "2026-01-28.clover",
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: "obj_e2e_webhook",
      },
    },
    livemode: false,
    pending_webhooks: 1,
    request: {
      id: null,
      idempotency_key: null,
    },
    type,
  });

test.describe("Stripe checkout full branch coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();
  const cleanupPlanIds = new Set<string>();

  const createAuthSession = async (scenario: string) => {
    const user = await createConfirmedUser({
      metadata: { scenario },
    });
    cleanupUserIds.add(user.id);
    const auth = await signInWithPassword(user.email, user.password);
    return {
      user,
      accessToken: auth.accessToken,
    };
  };

  const insertActiveSubscription = async (input: {
    userId: string;
    planId: string;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    status?: string;
  }) => {
    await adminClient.from("user_subscriptions").delete().eq("user_id", input.userId);
    const { error } = await adminClient.from("user_subscriptions").insert({
      user_id: input.userId,
      plan_id: input.planId,
      status: input.status ?? "active",
      stripe_customer_id: input.stripeCustomerId ?? null,
      stripe_subscription_id:
        input.stripeSubscriptionId ??
        `sub_e2e_${randomUUID().replace(/-/g, "").slice(0, 18)}`,
      current_period_start: new Date().toISOString(),
      current_period_end: isoInDays(30),
      cancel_at_period_end: false,
    });
    if (error) {
      throw error;
    }
  };

  const getTwoActiveStripePlanIds = async () => {
    const { data, error } = await adminClient
      .from("subscription_plans")
      .select("id")
      .eq("active", true)
      .not("stripe_price_id", "is", null)
      .limit(2);

    if (error) {
      throw error;
    }

    const ids = (data ?? [])
      .map((row) => (typeof row.id === "string" ? row.id : null))
      .filter((value): value is string => value !== null);

    return ids;
  };

  const getAnyCheckoutReadyPlanId = async () => {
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
        // Ignore invalid prices for the current Stripe key mode.
      }
    }

    return null;
  };

  const ensurePlanWithoutStripePrice = async () => {
    const { data: existing, error: existingError } = await adminClient
      .from("subscription_plans")
      .select("id")
      .eq("active", true)
      .is("stripe_price_id", null)
      .limit(1)
      .maybeSingle();

    if (existingError) {
      throw existingError;
    }

    if (existing && typeof existing.id === "string") {
      return existing.id;
    }

    const { data: templateData, error: templateError } = await adminClient
      .from("subscription_plans")
      .select("id, display_name, monthly_credits, price_cents, currency, active")
      .eq("active", true)
      .limit(1)
      .maybeSingle();

    if (templateError) {
      throw templateError;
    }

    const template = (templateData as SubscriptionPlanRow | null) ?? null;
    if (!template) {
      return null;
    }

    const planId = randomUUID();
    const insertPayload = {
      id: planId,
      display_name: `E2E no stripe ${Date.now()}`,
      monthly_credits:
        typeof template.monthly_credits === "number" ? template.monthly_credits : 100,
      price_cents: typeof template.price_cents === "number" ? template.price_cents : 900,
      currency:
        typeof template.currency === "string" && template.currency.length > 0
          ? template.currency
          : "eur",
      active: true,
      stripe_price_id: null,
    };

    const { error: insertError } = await adminClient
      .from("subscription_plans")
      .insert(insertPayload);
    if (insertError) {
      return null;
    }

    cleanupPlanIds.add(planId);
    return planId;
  };

  test.afterAll(async () => {
    for (const planId of cleanupPlanIds) {
      await adminClient.from("subscription_plans").delete().eq("id", planId);
    }

    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }

    await setStripeProcessingEnabled(true);
  });

  test("checkout endpoints require authentication", async ({ request }) => {
    const [subscriptionRes, creditsRes, portalRes] = await Promise.all([
      request.post("/api/stripe/checkout", { data: { plan_id: randomUUID() } }),
      request.post("/api/credits/checkout", { data: { pack_id: randomUUID() } }),
      request.post("/api/stripe/portal"),
    ]);

    expect(subscriptionRes.status()).toBe(401);
    expect(creditsRes.status()).toBe(401);
    expect(portalRes.status()).toBe(401);
  });

  test("subscription checkout covers validation and missing plan branches", async ({
    request,
  }) => {
    const { accessToken } = await createAuthSession("stripe-subscription-validation");

    const invalidJsonRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      data: "{invalid",
    });
    expect(invalidJsonRes.status()).toBe(400);

    const missingPlanRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {},
    });
    expect(missingPlanRes.status()).toBe(400);

    const unknownPlanRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        plan_id: randomUUID(),
      },
    });
    expect(unknownPlanRes.status()).toBe(404);
  });

  test("subscription checkout returns conflict when active subscription exists", async ({
    request,
  }) => {
    const { user, accessToken } = await createAuthSession("stripe-subscription-conflict");
    const planIds = await getTwoActiveStripePlanIds();
    test.skip(planIds.length === 0, "No active plan linked to Stripe.");

    const primaryPlanId = planIds[0]!;
    const secondaryPlanId = planIds[1] ?? null;

    await insertActiveSubscription({
      userId: user.id,
      planId: primaryPlanId,
      status: "active",
    });

    const samePlanRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { plan_id: primaryPlanId },
    });
    expect(samePlanRes.status()).toBe(409);
    const samePlanPayload = (await samePlanRes.json()) as {
      error?: string;
      active_plan_id?: string;
    };
    expect(samePlanPayload.active_plan_id).toBe(primaryPlanId);
    expect(samePlanPayload.error ?? "").toContain("already have this active plan");

    if (secondaryPlanId) {
      const otherPlanRes = await request.post("/api/stripe/checkout", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        data: { plan_id: secondaryPlanId },
      });
      expect(otherPlanRes.status()).toBe(409);
      const otherPlanPayload = (await otherPlanRes.json()) as { error?: string };
      expect(otherPlanPayload.error ?? "").toContain("upgrade or downgrade");
    }
  });

  test("subscription checkout blocks super admin unlimited mode", async ({ request }) => {
    const { user, accessToken } = await createAuthSession("stripe-subscription-admin-unlimited");
    const planId = await getAnyActiveStripePlanId();
    test.skip(!planId, "No active plan linked to Stripe.");

    await ensureSuperAdminRole(user.id, user.id);

    const loginRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    expect(loginRes.ok()).toBeTruthy();

    const modeRes = await request.put("/api/admin/mode", {
      data: {
        mode: "unlimited",
      },
    });
    expect(modeRes.ok()).toBeTruthy();

    const checkoutRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { plan_id: planId! },
    });
    expect(checkoutRes.status()).toBe(409);
    const payload = (await checkoutRes.json()) as { error?: string };
    expect(payload.error ?? "").toContain("unlimited mode");
  });

  test("subscription checkout handles plans that are not linked to Stripe", async ({
    request,
  }) => {
    const { accessToken } = await createAuthSession("stripe-plan-without-price");
    const noStripePlanId = await ensurePlanWithoutStripePrice();
    test.skip(!noStripePlanId, "Unable to prepare active plan without stripe_price_id.");

    const res = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        plan_id: noStripePlanId!,
      },
    });

    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("not linked to Stripe");
  });

  test("credit checkout covers validation and missing pack branches", async ({
    request,
  }) => {
    const { accessToken } = await createAuthSession("credits-checkout-validation");
    const packId = await getAnyActiveCreditPackId();
    test.skip(!packId, "No active credit pack found.");

    const invalidJsonRes = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      data: "{invalid",
    });
    expect(invalidJsonRes.status()).toBe(400);

    const missingPackRes = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {},
    });
    expect(missingPackRes.status()).toBe(400);

    const unknownPackRes = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        pack_id: randomUUID(),
      },
    });
    expect(unknownPackRes.status()).toBe(404);
  });

  test("credit checkout blocks super admin unlimited mode", async ({ request }) => {
    const { user, accessToken } = await createAuthSession("credits-admin-unlimited");
    const packId = await getAnyActiveCreditPackId();
    test.skip(!packId, "No active credit pack found.");

    await ensureSuperAdminRole(user.id, user.id);

    const loginRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    expect(loginRes.ok()).toBeTruthy();

    const modeRes = await request.put("/api/admin/mode", {
      data: {
        mode: "unlimited",
      },
    });
    expect(modeRes.ok()).toBeTruthy();

    const checkoutRes = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { pack_id: packId! },
    });
    expect(checkoutRes.status()).toBe(409);
    const payload = (await checkoutRes.json()) as { error?: string };
    expect(payload.error ?? "").toContain("unlimited mode");
  });

  test("subscription and credit checkout happy paths return Stripe URLs", async ({ request }) => {
    const { accessToken } = await createAuthSession("checkout-happy-paths");
    const [planId, packId] = await Promise.all([
      getAnyCheckoutReadyPlanId(),
      getAnyActiveCreditPackId(),
    ]);

    test.skip(!planId, "No active plan has a valid Stripe price for the current key mode.");
    test.skip(!packId, "No active credit pack found.");

    const subscriptionRes = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { plan_id: planId! },
    });
    expect(subscriptionRes.ok()).toBeTruthy();
    const subscriptionPayload = (await subscriptionRes.json()) as { url?: string };
    expect(subscriptionPayload.url ?? "").toContain("checkout.stripe.com");

    const creditsRes = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { pack_id: packId! },
    });
    expect(creditsRes.ok()).toBeTruthy();
    const creditsPayload = (await creditsRes.json()) as { url?: string };
    expect(creditsPayload.url ?? "").toContain("checkout.stripe.com");
  });

  test("billing portal covers missing profile and missing Stripe customer cleanup", async ({
    request,
  }) => {
    const noProfile = await createAuthSession("portal-no-profile");
    const noProfileRes = await request.post("/api/stripe/portal", {
      headers: {
        Authorization: `Bearer ${noProfile.accessToken}`,
      },
    });
    expect(noProfileRes.status()).toBe(404);

    const missingCustomer = await createAuthSession("portal-missing-customer");
    const anyPlanId = await getAnyActiveStripePlanId();
    test.skip(!anyPlanId, "No active plan linked to Stripe.");

    const fakeCustomerId = `cus_missing_${Date.now()}`;
    await insertActiveSubscription({
      userId: missingCustomer.user.id,
      planId: anyPlanId!,
      stripeCustomerId: fakeCustomerId,
      stripeSubscriptionId: `sub_missing_${Date.now()}`,
      status: "active",
    });

    const missingCustomerRes = await request.post("/api/stripe/portal", {
      headers: {
        Authorization: `Bearer ${missingCustomer.accessToken}`,
      },
    });
    expect(missingCustomerRes.status()).toBe(404);

    const { data: subscriptionRows, error: rowsError } = await adminClient
      .from("user_subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", missingCustomer.user.id)
      .limit(5);
    if (rowsError) {
      throw rowsError;
    }

    for (const row of subscriptionRows ?? []) {
      expect(row.stripe_customer_id).not.toBe(fakeCustomerId);
    }
  });

  test("webhook rejects malformed calls and supports disabled mode, in-progress and replay", async ({
    request,
  }) => {
    const stripe = new Stripe(e2eEnv.stripeSecretKey);
    await setStripeProcessingEnabled(true);

    const missingSignatureRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
      },
      data: "{}",
    });
    expect(missingSignatureRes.status()).toBe(400);

    const invalidSignatureRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": "t=0,v1=invalid",
      },
      data: "{}",
    });
    expect(invalidSignatureRes.status()).toBe(400);

    const disabledEventId = `evt_e2e_disabled_${Date.now()}`;
    const disabledPayload = buildWebhookPayload(disabledEventId);
    const disabledSignature = stripe.webhooks.generateTestHeaderString({
      payload: disabledPayload,
      secret: e2eEnv.stripeWebhookSecret,
    });

    await setStripeProcessingEnabled(false);
    const disabledRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": disabledSignature,
      },
      data: disabledPayload,
    });
    expect(disabledRes.status()).toBe(503);
    const disabledJson = (await disabledRes.json()) as { code?: string };
    expect(disabledJson.code).toBe("STRIPE_DISABLED");
    await setStripeProcessingEnabled(true);
    await new Promise((resolve) => setTimeout(resolve, 5_500));

    const inProgressEventId = `evt_e2e_in_progress_${Date.now()}`;
    const inProgressPayload = buildWebhookPayload(inProgressEventId);
    const inProgressSignature = stripe.webhooks.generateTestHeaderString({
      payload: inProgressPayload,
      secret: e2eEnv.stripeWebhookSecret,
    });

    const { error: seedError } = await adminClient.from("stripe_webhook_events").upsert(
      {
        event_id: inProgressEventId,
        event_type: "charge.succeeded",
        status: "processing",
        attempt_count: 1,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "event_id" }
    );
    if (seedError) {
      throw seedError;
    }

    const inProgressRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": inProgressSignature,
      },
      data: inProgressPayload,
    });
    expect(inProgressRes.status()).toBe(409);

    const replayEventId = `evt_e2e_replay_${Date.now()}`;
    const replayPayload = buildWebhookPayload(replayEventId);
    const replaySignature = stripe.webhooks.generateTestHeaderString({
      payload: replayPayload,
      secret: e2eEnv.stripeWebhookSecret,
    });

    const firstReplayRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": replaySignature,
      },
      data: replayPayload,
    });
    expect(firstReplayRes.ok()).toBeTruthy();

    const duplicateReplayRes = await request.post("/api/stripe/webhook", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": replaySignature,
      },
      data: replayPayload,
    });
    expect(duplicateReplayRes.ok()).toBeTruthy();
    const duplicatePayload = (await duplicateReplayRes.json()) as { duplicate?: boolean };
    expect(duplicatePayload.duplicate).toBe(true);
  });
});
