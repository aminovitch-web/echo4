import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  signInWithPassword,
} from "./helpers/supabase";

test.describe("User billing and security branch coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();
  let accessToken = "";

  test.beforeAll(async () => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-user-billing-security"),
      password: buildRandomPassword(),
      metadata: { scenario: "user-billing-security-branches" },
    });
    cleanupUserIds.add(user.id);
    const signIn = await signInWithPassword(user.email, user.password);
    accessToken = signIn.accessToken;
  });

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("security events rejects invalid JSON body", async ({ request }) => {
    const res = await request.post("/api/security/events", {
      headers: { "content-type": "application/json" },
      data: "{not-json",
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toMatch(/Invalid JSON body|Invalid event_type/i);
  });

  test("security events rejects invalid event_type", async ({ request }) => {
    const res = await request.post("/api/security/events", {
      data: {
        event_type: "unknown_event_type",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("Invalid event_type");
  });

  test("security events requires auth for login_success", async ({ request }) => {
    const res = await request.post("/api/security/events", {
      data: {
        event_type: "login_success",
      },
    });
    expect(res.status()).toBe(401);
  });

  test("security events accepts unauthenticated login_failed signal", async ({ request }) => {
    const res = await request.post("/api/security/events", {
      data: {
        event_type: "login_failed",
        metadata: {
          source: "e2e",
        },
      },
    });
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as { ok?: boolean };
    expect(payload.ok).toBe(true);
  });

  test("admin role endpoint rejects anonymous requests", async ({ request }) => {
    const res = await request.get("/api/admin/role");
    expect(res.status()).toBe(401);
  });

  test("admin role endpoint returns non-admin flags for regular user", async ({ request }) => {
    const res = await request.get("/api/admin/role", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as {
      role?: string | null;
      is_admin?: boolean;
      is_super_admin?: boolean;
    };
    expect(payload.role ?? null).toBeNull();
    expect(payload.is_admin).toBe(false);
    expect(payload.is_super_admin).toBe(false);
  });

  test("stripe checkout rejects invalid JSON body", async ({ request }) => {
    const res = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      data: "{invalid",
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toMatch(/Invalid JSON body|plan_id/i);
  });

  test("stripe checkout requires plan_id", async ({ request }) => {
    const res = await request.post("/api/stripe/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {},
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("plan_id");
  });

  test("credits checkout rejects invalid JSON body", async ({ request }) => {
    const res = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      data: "{invalid",
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toMatch(/Invalid JSON body|pack_id/i);
  });

  test("credits checkout requires pack_id", async ({ request }) => {
    const res = await request.post("/api/credits/checkout", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {},
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("pack_id");
  });
});
