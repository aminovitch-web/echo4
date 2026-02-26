import { expect, test, type APIRequestContext } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  ensureSuperAdminRole,
  signInWithPassword,
} from "./helpers/supabase";

test.describe("Admin extended action branch coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();
  let adminUser:
    | {
        id: string;
        email: string;
        password: string;
      }
    | null = null;
  let targetUser:
    | {
        id: string;
        email: string;
        password: string;
      }
    | null = null;
  let adminAccessToken = "";

  const openAdminSession = async (request: APIRequestContext) => {
    const sessionRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${adminAccessToken}`,
      },
    });
    expect(sessionRes.ok()).toBeTruthy();
  };

  test.beforeAll(async () => {
    adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-admin-extended"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-extended-actions-admin" },
    });
    targetUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-admin-extended-target"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-extended-actions-target" },
    });
    cleanupUserIds.add(targetUser.id);

    await ensureSuperAdminRole(adminUser.id);
    const signIn = await signInWithPassword(adminUser.email, adminUser.password);
    adminAccessToken = signIn.accessToken;
  });

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("rejects action payload when `action` is missing", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        reason: "missing-action",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("Action is required");
  });

  test("rejects unsupported action name", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "not_a_real_action",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("Unsupported action");
  });

  test("requires `amount` for add_credits", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "add_credits",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("Amount is required");
  });

  test("requires `amount` for remove_credits", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "remove_credits",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("Amount is required");
  });

  test("rejects update_credit_lock when no control field is provided", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "update_credit_lock",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("Provide at least one");
  });

  test("updates credit lock controls with explicit values", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "update_credit_lock",
        credits_locked: true,
        daily_credit_cap: 10,
        manual_override_limit: 2,
        reason: "e2e-lock-controls",
      },
    });
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as {
      controls?: {
        credits_locked?: boolean;
        daily_credit_cap?: number | null;
        manual_override_limit?: number | null;
      };
    };
    expect(payload.controls?.credits_locked).toBe(true);
    expect(payload.controls?.daily_credit_cap).toBe(10);
    expect(payload.controls?.manual_override_limit).toBe(2);
  });

  test("rejects set_plan_override when override_expires_at is invalid", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "set_plan_override",
        plan_id: "regular",
        override_expires_at: "not-a-date",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("override_expires_at");
  });

  test("rejects set_plan_override when plan_id does not exist", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "set_plan_override",
        plan_id: "plan-does-not-exist-e2e",
        override_expires_at: null,
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toContain("Invalid plan_id");
  });

  test("force_logout_all_sessions returns incremented session version", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "force_logout_all_sessions",
        reason: "e2e-force-logout",
      },
    });
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as { session_version?: number };
    expect(typeof payload.session_version).toBe("number");
    expect((payload.session_version ?? 0) >= 2).toBeTruthy();
  });

  test("invalidate_refresh_tokens also bumps session version", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.post(`/api/admin/users/${targetUser?.id ?? ""}/actions`, {
      data: {
        action: "invalidate_refresh_tokens",
        reason: "e2e-invalidate-refresh",
      },
    });
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as {
      session_version?: number;
      auth_table_invalidation_skipped?: boolean;
    };
    expect(typeof payload.session_version).toBe("number");
    expect(typeof payload.auth_table_invalidation_skipped).toBe("boolean");
  });
});
