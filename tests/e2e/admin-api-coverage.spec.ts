import { expect, test, type APIResponse } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  countAdminActions,
  createConfirmedUser,
  deleteUserById,
  ensureAdminRole,
  getSystemSettings,
  signInWithPassword,
} from "./helpers/supabase";

const assertOk = async (response: APIResponse, message: string) => {
  if (response.ok()) {
    return;
  }

  let details = "";
  try {
    const payload = (await response.json()) as Record<string, unknown>;
    details = JSON.stringify(payload);
  } catch {
    details = await response.text();
  }

  expect(
    response.ok(),
    `${message}: ${response.status()} ${response.statusText()} ${details}`
  ).toBeTruthy();
};

test.describe("Admin API full-surface coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("admin session can read all analytics/log surfaces", async ({ request }) => {
    const adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-admin-surface"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-api-read-surface" },
    });
    const targetUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-admin-target"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-api-read-target" },
    });

    // Do not cleanup admin users: immutable admin logs reference admin_user_id with RESTRICT.
    cleanupUserIds.add(targetUser.id);

    await ensureAdminRole(adminUser.id, "super_admin");
    const { accessToken } = await signInWithPassword(adminUser.email, adminUser.password);

    await assertOk(
      await request.post("/api/admin/session", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
      "Failed to open admin session"
    );

    const sessionStateRes = await request.get("/api/admin/session");
    await assertOk(sessionStateRes, "Failed to read admin session");
    const sessionPayload = (await sessionStateRes.json()) as {
      authenticated?: boolean;
      role?: string;
    };
    expect(sessionPayload.authenticated).toBe(true);
    expect(sessionPayload.role).toBe("super_admin");

    const dashboardRes = await request.get("/api/admin/dashboard");
    await assertOk(dashboardRes, "Failed to load /api/admin/dashboard");
    const dashboardPayload = (await dashboardRes.json()) as { widgets?: Record<string, unknown> };
    expect(typeof dashboardPayload.widgets).toBe("object");

    const revenueRes = await request.get("/api/admin/revenue");
    await assertOk(revenueRes, "Failed to load /api/admin/revenue");

    const monitoringRes = await request.get("/api/admin/monitoring");
    await assertOk(monitoringRes, "Failed to load /api/admin/monitoring");

    const usersRes = await request.get("/api/admin/users?page=1&per_page=5");
    await assertOk(usersRes, "Failed to load /api/admin/users");
    const usersPayload = (await usersRes.json()) as { rows?: unknown[] };
    expect(Array.isArray(usersPayload.rows)).toBeTruthy();

    const userDetailRes = await request.get(`/api/admin/users/${targetUser.id}`);
    await assertOk(userDetailRes, "Failed to load /api/admin/users/[id]");
    const userDetailPayload = (await userDetailRes.json()) as { user?: { id?: string } };
    expect(userDetailPayload.user?.id).toBe(targetUser.id);

    const ledgerRes = await request.get("/api/admin/ledger?limit=20");
    await assertOk(ledgerRes, "Failed to load /api/admin/ledger");
    const ledgerPayload = (await ledgerRes.json()) as { rows?: unknown[] };
    expect(Array.isArray(ledgerPayload.rows)).toBeTruthy();

    const logCountsRes = await request.get("/api/admin/logs?mode=counts");
    await assertOk(logCountsRes, "Failed to load /api/admin/logs counts");
    const logCountsPayload = (await logCountsRes.json()) as {
      counts?: Record<string, unknown>;
    };
    expect(typeof logCountsPayload.counts).toBe("object");

    await assertOk(
      await request.get("/api/admin/logs?section=stripe_webhooks&page=1&limit=10"),
      "Failed to load /api/admin/logs stripe_webhooks"
    );
    await assertOk(
      await request.get("/api/admin/logs?section=system_events&page=1&limit=10"),
      "Failed to load /api/admin/logs system_events"
    );
    await assertOk(
      await request.get("/api/admin/logs?section=admin_actions&page=1&limit=10"),
      "Failed to load /api/admin/logs admin_actions"
    );

    const securityRes = await request.get("/api/admin/security?page=1&per_page=20");
    await assertOk(securityRes, "Failed to load /api/admin/security");
    const securityPayload = (await securityRes.json()) as { rows?: unknown[] };
    expect(Array.isArray(securityPayload.rows)).toBeTruthy();

    const settingsRes = await request.get("/api/admin/system-settings");
    await assertOk(settingsRes, "Failed to load /api/admin/system-settings");
    const settingsPayload = (await settingsRes.json()) as { settings?: Record<string, unknown> };
    expect(typeof settingsPayload.settings).toBe("object");

    const aiSettingsRes = await request.get("/api/admin/ai-settings");
    await assertOk(aiSettingsRes, "Failed to load /api/admin/ai-settings");
    const aiSettingsPayload = (await aiSettingsRes.json()) as {
      settings?: Record<string, unknown>;
      model_catalog?: unknown[];
    };
    expect(typeof aiSettingsPayload.settings).toBe("object");
    expect(Array.isArray(aiSettingsPayload.model_catalog)).toBeTruthy();

    await request.delete("/api/admin/session");
  });

  test("remaining admin action and system-tool branches are covered", async ({ request }) => {
    const adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-admin-actions2"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-api-remaining-actions" },
    });
    const targetUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-admin-actions-target2"),
      password: buildRandomPassword(),
      metadata: { scenario: "admin-api-remaining-target" },
    });

    cleanupUserIds.add(targetUser.id);
    await ensureAdminRole(adminUser.id, "super_admin");
    const { accessToken } = await signInWithPassword(adminUser.email, adminUser.password);

    await assertOk(
      await request.post("/api/admin/session", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
      "Failed to open admin session"
    );

    const beforeSettings = await getSystemSettings();

    const systemToggleRes = await request.put("/api/admin/system-settings", {
      data: { ai_requests_enabled: !beforeSettings.aiRequestsEnabled },
    });
    await assertOk(systemToggleRes, "Failed to update system settings");

    const restoreSettingsRes = await request.put("/api/admin/system-settings", {
      data: {
        ai_requests_enabled: beforeSettings.aiRequestsEnabled,
        stripe_enabled: beforeSettings.stripeEnabled,
        maintenance_mode: beforeSettings.maintenanceMode,
      },
    });
    await assertOk(restoreSettingsRes, "Failed to restore system settings");

    const aiGetRes = await request.get("/api/admin/ai-settings");
    await assertOk(aiGetRes, "Failed to fetch AI settings");
    const aiPayload = (await aiGetRes.json()) as {
      settings?: {
        temperature?: number;
        top_p?: number;
        enabled_models?: string[];
        default_model?: string;
      };
    };
    const enabledModels = aiPayload.settings?.enabled_models ?? ["gpt-4o-mini"];
    const defaultModel = aiPayload.settings?.default_model ?? enabledModels[0] ?? "gpt-4o-mini";

    const aiPutRes = await request.put("/api/admin/ai-settings", {
      data: {
        temperature: aiPayload.settings?.temperature ?? 0.7,
        top_p: aiPayload.settings?.top_p ?? 1,
        enabled_models: enabledModels,
        default_model: defaultModel,
      },
    });
    await assertOk(aiPutRes, "Failed to update AI settings");

    const runAction = async (payload: Record<string, unknown>, context: string) => {
      const response = await request.post(`/api/admin/users/${targetUser.id}/actions`, {
        data: payload,
      });
      await assertOk(response, context);
      return response;
    };

    await runAction({ action: "suspend_user", reason: "e2e-suspend" }, "suspend_user");
    await runAction({ action: "ban_user", reason: "e2e-ban" }, "ban_user");
    await runAction({ action: "soft_delete_user", reason: "e2e-soft-delete" }, "soft_delete_user");
    await runAction(
      { action: "force_balance_recalculation", reason: "e2e-recalc" },
      "force_balance_recalculation"
    );
    await runAction(
      { action: "invalidate_refresh_tokens", reason: "e2e-invalidate-refresh" },
      "invalidate_refresh_tokens"
    );

    const unsupportedToolRes = await request.post("/api/admin/system-tools", {
      data: { action: "unknown_action" },
    });
    expect(unsupportedToolRes.status()).toBe(400);

    expect(
      (await request.post("/api/admin/system-tools", {
        data: { action: "simulate_stripe_renewal" },
      })).status()
    ).toBe(400);
    expect(
      (await request.post("/api/admin/system-tools", {
        data: { action: "simulate_credit_purchase" },
      })).status()
    ).toBe(400);
    expect(
      (await request.post("/api/admin/system-tools", {
        data: { action: "force_webhook_reprocessing" },
      })).status()
    ).toBe(400);
    expect(
      (await request.post("/api/admin/system-tools", {
        data: { action: "force_ledger_reconciliation" },
      })).status()
    ).toBe(400);

    const reconciliationRes = await request.post("/api/admin/system-tools", {
      data: {
        action: "force_ledger_reconciliation",
        user_id: targetUser.id,
      },
    });
    await assertOk(reconciliationRes, "force_ledger_reconciliation");

    const auditCount = await countAdminActions(targetUser.id, [
      "suspend_user",
      "ban_user",
      "soft_delete_user",
      "force_balance_recalculation",
      "invalidate_refresh_tokens",
    ]);
    expect(auditCount).toBeGreaterThanOrEqual(5);

    await request.delete("/api/admin/session");
  });
});
