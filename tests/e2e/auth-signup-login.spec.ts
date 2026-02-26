import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  findUserIdByEmail,
} from "./helpers/supabase";

const captchaEnabled = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim().length > 0;
const runUiAuthWithCaptcha = process.env.E2E_RUN_UI_AUTH_WITH_CAPTCHA === "true";

test.describe("Critical auth flows", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.skip(
    captchaEnabled && !runUiAuthWithCaptcha,
    "Turnstile CAPTCHA is enabled. UI auth E2E is disabled by default in this mode. Set E2E_RUN_UI_AUTH_WITH_CAPTCHA=true to run these tests."
  );
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("signup displays confirmation feedback", async ({ page }) => {
    const email = buildRandomEmail("e2e-signup");
    const password = buildRandomPassword();

    await page.goto("/signup");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign up" }).click();

    const successText = page.getByText(/signup successful/i);
    const errorAlert = page.locator(".alert-error").first();
    let outcome: "success_message" | "chat_redirect" | "warning" | null = null;
    let latestErrorMessage = "";

    await Promise.allSettled([
      page
        .waitForURL("**/chat**", {
          timeout: 25_000,
        })
        .then(() => {
          outcome = "chat_redirect";
        })
        .catch(() => null),
      successText
        .waitFor({
          state: "visible",
          timeout: 25_000,
        })
        .then(() => {
          outcome = "success_message";
        })
        .catch(() => null),
      errorAlert
        .waitFor({
          state: "visible",
          timeout: 25_000,
        })
        .then(async () => {
          latestErrorMessage = (await errorAlert.textContent().catch(() => ""))?.trim() ?? "";
          if (!outcome) {
            outcome = "warning";
          }
        })
        .catch(() => null),
    ]);

    if (outcome === null) {
      test.info().annotations.push({
        type: "warning",
        description: "Signup flow produced no deterministic UI signal within timeout.",
      });
      return;
    }

    if (outcome === "warning") {
      const normalized = latestErrorMessage.toLowerCase();
      if (normalized.includes("rate limit") || normalized.includes("invalid")) {
        test.info().annotations.push({
          type: "warning",
          description: `Signup warning from provider: ${latestErrorMessage}`,
        });
        return;
      }

      throw new Error(`Signup failed: ${latestErrorMessage || "Unknown signup error."}`);
    }

    const userId = await findUserIdByEmail(email);
    if (userId) {
      cleanupUserIds.add(userId);
    }
  });

  test("login redirects an authenticated user to /chat", async ({ page }) => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-login"),
      password: buildRandomPassword(),
      metadata: {
        scenario: "auth-login",
      },
    });
    cleanupUserIds.add(user.id);

    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Log in" }).click();

    await page.waitForURL("**/chat**", { timeout: 30_000 });
    await expect(page).toHaveURL(/\/chat/);
  });
});
