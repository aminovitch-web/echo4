import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  ensureAdminRole,
} from "./helpers/supabase";

const captchaEnabled = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim().length > 0;
const runUiAuthWithCaptcha = process.env.E2E_RUN_UI_AUTH_WITH_CAPTCHA === "true";

test.describe("UI route smoke coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("public routes load successfully", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/login");
    await expect(page.getByRole("button", { name: /log in/i })).toBeVisible();

    await page.goto("/signup");
    await expect(page.getByRole("button", { name: /sign up/i })).toBeVisible();

    await page.goto("/forgot-password");
    await expect(page.getByRole("button", { name: /send reset link/i })).toBeVisible();

    await page.goto("/reset-password");
    await expect(page.getByRole("heading", { name: /reset password/i })).toBeVisible({
      timeout: 30_000,
    });

    await page.goto("/pricing");
    await expect(page.getByText(/pricing/i).first()).toBeVisible();

    await page.goto("/admin-access");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /log in/i })).toBeVisible();
  });

  test("authenticated user routes resolve to chat surface", async ({ page }) => {
    test.skip(
      captchaEnabled && !runUiAuthWithCaptcha,
      "Turnstile CAPTCHA is enabled. UI login flow is skipped by default in E2E."
    );

    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-ui-user"),
      password: buildRandomPassword(),
      metadata: { scenario: "ui-routes-user" },
    });
    cleanupUserIds.add(user.id);

    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Log in" }).click();

    await page.waitForURL("**/chat**", { timeout: 30_000 });
    await expect(page).toHaveURL(/\/chat/);

    await page.goto("/chat");
    await expect(page).toHaveURL(/\/chat/);

    await page.goto("/dashboard");
    await page.waitForURL("**/chat**", { timeout: 30_000 });
    await expect(page).toHaveURL(/\/chat/);

    await page.goto("/settings");
    await page.waitForURL("**/chat**", { timeout: 30_000 });
    await expect(page).toHaveURL(/\/chat/);
  });

  test("admin UI routes load with active admin session", async ({ page }) => {
    test.skip(
      captchaEnabled && !runUiAuthWithCaptcha,
      "Turnstile CAPTCHA is enabled. UI login flow is skipped by default in E2E."
    );

    const adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-ui-admin"),
      password: buildRandomPassword(),
      metadata: { scenario: "ui-routes-admin" },
    });
    const targetUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-ui-admin-target"),
      password: buildRandomPassword(),
      metadata: { scenario: "ui-routes-admin-target" },
    });
    cleanupUserIds.add(targetUser.id);

    await ensureAdminRole(adminUser.id, "super_admin");
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminUser.email);
    await page.getByLabel("Password").fill(adminUser.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL("**/chat**", { timeout: 30_000 });

    await page.goto("/admin-access");
    await page.waitForURL("**/admin/dashboard**", { timeout: 30_000 });

    await page.goto("/admin");
    await page.waitForURL("**/admin/dashboard**", { timeout: 30_000 });

    await page.goto("/admin/dashboard");
    await expect(page.getByRole("heading", { name: /Revenue Overview/i })).toBeVisible();

    await page.goto("/admin/users");
    await expect(page.getByRole("heading", { name: /Users Management/i })).toBeVisible();

    await page.goto(`/admin/users/${targetUser.id}`);
    await expect(page.getByRole("heading", { name: /User Detail/i })).toBeVisible();

    await page.goto("/admin/ledger");
    await expect(page.getByRole("heading", { name: /Credit Ledger/i })).toBeVisible();

    await page.goto("/admin/revenue");
    await expect(page.getByRole("heading", { name: /Revenue Analytics/i })).toBeVisible();

    await page.goto("/admin/monitoring");
    await expect(
      page.getByRole("heading", { name: /Cost & Usage Monitoring/i })
    ).toBeVisible();

    await page.goto("/admin/ai-control");
    await expect(
      page.getByRole("heading", { name: /Runtime AI Configuration/i })
    ).toBeVisible();

    await page.goto("/admin/logs");
    await expect(page.getByRole("heading", { name: /Operational Logs/i })).toBeVisible();

    await page.goto("/admin/security");
    await expect(page.getByRole("heading", { name: /IP & Security/i })).toBeVisible();

    await page.goto("/admin/system-tools");
    await expect(
      page.getByRole("heading", { name: /Super Admin Controls/i })
    ).toBeVisible();
  });
});
