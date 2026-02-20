import { expect, test, type APIResponse } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  countAdminActions,
  createConfirmedUser,
  deleteUserById,
  ensureSuperAdminRole,
  getAnyActivePlanId,
  getSystemSettings,
  signInWithPassword,
} from "./helpers/supabase";

test.describe("Admin critical actions", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  const assertOk = async (response: APIResponse) => {
    if (response.ok()) {
      return;
    }

    let bodyText = "";
    try {
      const body = (await response.json()) as Record<string, unknown>;
      bodyText = JSON.stringify(body);
    } catch {
      bodyText = await response.text();
    }

    expect(
      response.ok(),
      `Expected successful response, got ${response.status()} ${response.statusText()}: ${bodyText}`
    ).toBeTruthy();
  };

  test("super_admin can perform secured user and system actions with audit logs", async ({
    request,
  }) => {
    const adminUser = await createConfirmedUser({
      metadata: {
        scenario: "admin-actions-admin",
      },
    });
    const targetUser = await createConfirmedUser({
      metadata: {
        scenario: "admin-actions-target",
      },
    });
    cleanupUserIds.add(targetUser.id);
    // Do not cleanup admin user: admin_action_logs.admin_user_id is ON DELETE RESTRICT.

    await ensureSuperAdminRole(adminUser.id);
    const { accessToken } = await signInWithPassword(adminUser.email, adminUser.password);

    const sessionRes = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    await assertOk(sessionRes);

    const addCreditsRes = await request.post(`/api/admin/users/${targetUser.id}/actions`, {
      data: {
        action: "add_credits",
        amount: 5,
        reason: "e2e-admin-add",
      },
    });
    await assertOk(addCreditsRes);

    const removeCreditsRes = await request.post(`/api/admin/users/${targetUser.id}/actions`, {
      data: {
        action: "remove_credits",
        amount: 2,
        reason: "e2e-admin-remove",
      },
    });
    await assertOk(removeCreditsRes);

    const lockRes = await request.post(`/api/admin/users/${targetUser.id}/actions`, {
      data: {
        action: "update_credit_lock",
        credits_locked: true,
        daily_credit_cap: 50,
        manual_override_limit: 5,
        reason: "e2e-credit-lock",
      },
    });
    await assertOk(lockRes);

    const forceLogoutRes = await request.post(`/api/admin/users/${targetUser.id}/actions`, {
      data: {
        action: "force_logout_all_sessions",
        reason: "e2e-force-logout",
      },
    });
    await assertOk(forceLogoutRes);

    const planId = await getAnyActivePlanId();
    if (planId) {
      const overrideRes = await request.post(`/api/admin/users/${targetUser.id}/actions`, {
        data: {
          action: "set_plan_override",
          plan_id: planId,
          override_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          reason: "e2e-plan-override",
        },
      });
      await assertOk(overrideRes);
    }

    const beforeSettings = await getSystemSettings();
    const targetMaintenanceMode = !beforeSettings.maintenanceMode;

    const settingsUpdateRes = await request.put("/api/admin/system-settings", {
      data: {
        maintenance_mode: targetMaintenanceMode,
      },
    });
    await assertOk(settingsUpdateRes);

    const settingsRestoreRes = await request.put("/api/admin/system-settings", {
      data: {
        maintenance_mode: beforeSettings.maintenanceMode,
      },
    });
    await assertOk(settingsRestoreRes);

    const auditCount = await countAdminActions(targetUser.id, [
      "add_credits",
      "remove_credits",
      "update_credit_lock",
      "force_logout_all_sessions",
      "set_plan_override",
    ]);
    expect(auditCount).toBeGreaterThanOrEqual(planId ? 5 : 4);

    await request.delete("/api/admin/session");
  });
});
