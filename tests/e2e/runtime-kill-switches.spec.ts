import Stripe from "stripe";
import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  ensureAdminRole,
  signInWithPassword,
} from "./helpers/supabase";

test.describe("Runtime kill-switch coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("AI and Stripe global switches effectively block runtime routes", async ({
    request,
  }) => {
    const adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-runtime-admin"),
      password: buildRandomPassword(),
      metadata: { scenario: "runtime-switch-admin" },
    });
    const appUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-runtime-user"),
      password: buildRandomPassword(),
      metadata: { scenario: "runtime-switch-user" },
    });

    cleanupUserIds.add(appUser.id);
    await ensureAdminRole(adminUser.id, "super_admin");

    const { accessToken: adminAccessToken } = await signInWithPassword(
      adminUser.email,
      adminUser.password
    );
    const { accessToken: userAccessToken } = await signInWithPassword(
      appUser.email,
      appUser.password
    );

    const openAdminSessionRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${adminAccessToken}`,
      },
    });
    expect(openAdminSessionRes.ok()).toBeTruthy();

    const settingsRes = await request.get("/api/admin/system-settings");
    expect(settingsRes.ok()).toBeTruthy();
    const settingsPayload = (await settingsRes.json()) as {
      settings?: {
        ai_requests_enabled?: boolean;
        stripe_enabled?: boolean;
        maintenance_mode?: boolean;
      };
    };

    const originalAiEnabled = settingsPayload.settings?.ai_requests_enabled !== false;
    const originalStripeEnabled = settingsPayload.settings?.stripe_enabled !== false;
    const originalMaintenanceMode = settingsPayload.settings?.maintenance_mode === true;

    try {
      const disableAiRes = await request.put("/api/admin/system-settings", {
        data: {
          ai_requests_enabled: false,
          stripe_enabled: originalStripeEnabled,
          maintenance_mode: originalMaintenanceMode,
        },
      });
      expect(disableAiRes.ok()).toBeTruthy();

      const chatAccessRes = await request.get("/api/chat/access", {
        headers: { Authorization: `Bearer ${userAccessToken}` },
      });
      expect(chatAccessRes.status()).toBe(503);
      const chatAccessPayload = (await chatAccessRes.json()) as { code?: string };
      expect(chatAccessPayload.code).toBe("AI_REQUESTS_DISABLED");

      const chatRes = await request.post("/api/chat", {
        headers: { Authorization: `Bearer ${userAccessToken}` },
        data: { message: "Hello from E2E" },
      });
      expect(chatRes.status()).toBe(503);
      const chatPayload = (await chatRes.json()) as { code?: string };
      expect(chatPayload.code).toBe("AI_REQUESTS_DISABLED");

      const chatEditRes = await request.post("/api/chat/edit", {
        headers: { Authorization: `Bearer ${userAccessToken}` },
        data: {
          conversation_id: "fake-conversation-id",
          message_id: "fake-message-id",
          content: "Edited content",
        },
      });
      expect(chatEditRes.status()).toBe(503);
      const chatEditPayload = (await chatEditRes.json()) as { code?: string };
      expect(chatEditPayload.code).toBe("AI_REQUESTS_DISABLED");

      const transcribeRes = await request.post("/api/transcribe", {
        headers: { Authorization: `Bearer ${userAccessToken}` },
        data: {},
      });
      expect(transcribeRes.status()).toBe(503);
      const transcribePayload = (await transcribeRes.json()) as { code?: string };
      expect(transcribePayload.code).toBe("AI_REQUESTS_DISABLED");

      const disableStripeRes = await request.put("/api/admin/system-settings", {
        data: {
          ai_requests_enabled: originalAiEnabled,
          stripe_enabled: false,
          maintenance_mode: originalMaintenanceMode,
        },
      });
      expect(disableStripeRes.ok()).toBeTruthy();

      const stripe = new Stripe(e2eEnv.stripeSecretKey);
      const eventId = `evt_killswitch_${Date.now()}`;
      const eventPayload = JSON.stringify({
        id: eventId,
        object: "event",
        api_version: "2026-01-28.clover",
        created: Math.floor(Date.now() / 1000),
        data: {
          object: {
            id: "obj_killswitch_1",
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

      const webhookRes = await request.post("/api/stripe/webhook", {
        headers: {
          "content-type": "application/json",
          "stripe-signature": signatureHeader,
        },
        data: eventPayload,
      });
      expect(webhookRes.status()).toBe(503);
      const webhookPayload = (await webhookRes.json()) as { code?: string };
      expect(webhookPayload.code).toBe("STRIPE_DISABLED");
    } finally {
      await request.put("/api/admin/system-settings", {
        data: {
          ai_requests_enabled: originalAiEnabled,
          stripe_enabled: originalStripeEnabled,
          maintenance_mode: originalMaintenanceMode,
        },
      });
      await request.delete("/api/admin/session");
    }
  });
});
