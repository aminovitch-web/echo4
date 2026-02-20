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

test.describe("Admin RBAC coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("non-admin cannot bootstrap admin session", async ({ request }) => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-rbac-non-admin"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-rbac-non-admin" },
    });
    cleanupUserIds.add(user.id);

    const { accessToken } = await signInWithPassword(user.email, user.password);
    const sessionRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    expect(sessionRes.status()).toBe(403);
  });

  test("admin (non super_admin) can access admin surfaces but not super-admin endpoints", async ({
    request,
  }) => {
    const adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-rbac-admin"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-rbac-admin" },
    });

    // Keep admin users: immutable audit logs reference admin_user_id.
    await ensureAdminRole(adminUser.id, "admin");
    const { accessToken } = await signInWithPassword(adminUser.email, adminUser.password);

    const openSessionRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    expect(openSessionRes.ok()).toBeTruthy();

    const dashboardRes = await request.get("/api/admin/dashboard");
    expect(dashboardRes.ok()).toBeTruthy();

    const superAdminLogsRes = await request.get(
      "/api/admin/logs?section=stripe_webhooks&page=1&limit=10"
    );
    expect(superAdminLogsRes.status()).toBe(403);

    const superAdminSettingsPutRes = await request.put("/api/admin/system-settings", {
      data: {
        maintenance_mode: true,
      },
    });
    expect(superAdminSettingsPutRes.status()).toBe(403);

    await request.delete("/api/admin/session");
  });
});
