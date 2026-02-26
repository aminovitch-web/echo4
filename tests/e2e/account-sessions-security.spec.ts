import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  signInWithPassword,
} from "./helpers/supabase";

const authHeaders = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
});

test.describe("Account sessions security center", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();
  let user:
    | {
        id: string;
        email: string;
        password: string;
      }
    | null = null;
  let accessToken = "";

  test.beforeAll(async () => {
    user = await createConfirmedUser({
      email: buildRandomEmail("e2e-user-sessions"),
      password: buildRandomPassword(),
      metadata: {
        scenario: "account-sessions-security",
      },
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

  test("authenticated user can list account sessions and device metadata", async ({
    request,
  }) => {
    const sessionsRes = await request.get("/api/account/sessions", {
      headers: authHeaders(accessToken),
    });
    expect(sessionsRes.ok()).toBeTruthy();

    const payload = (await sessionsRes.json()) as {
      available?: boolean;
      current_session_id?: string | null;
      sessions?: Array<{
        id?: string;
        is_current?: boolean;
        is_active?: boolean;
        device_label?: string;
        ip?: string | null;
        user_agent?: string | null;
      }>;
      error?: string;
    };

    expect(typeof payload.available).toBe("boolean");
    expect(Array.isArray(payload.sessions)).toBeTruthy();
    expect(
      payload.current_session_id === null ||
        typeof payload.current_session_id === "string"
    ).toBeTruthy();

    const firstSession = Array.isArray(payload.sessions) ? payload.sessions[0] : null;
    if (firstSession) {
      expect(typeof firstSession.id).toBe("string");
      expect(typeof firstSession.is_current).toBe("boolean");
      expect(typeof firstSession.is_active).toBe("boolean");
      expect(typeof firstSession.device_label).toBe("string");
      expect(
        firstSession.ip === null || typeof firstSession.ip === "string"
      ).toBeTruthy();
      expect(
        firstSession.user_agent === null || typeof firstSession.user_agent === "string"
      ).toBeTruthy();
    }
  });

  test("revoke-all sessions invalidates the current token and allows re-login", async ({
    request,
  }) => {
    const revokeRes = await request.delete("/api/account/sessions", {
      headers: authHeaders(accessToken),
    });
    expect(revokeRes.ok()).toBeTruthy();

    const revokePayload = (await revokeRes.json()) as {
      ok?: boolean;
      session_version?: number;
      auth_table_invalidation_skipped?: boolean;
      error?: string;
    };
    expect(revokePayload.ok).toBe(true);
    expect(typeof revokePayload.session_version).toBe("number");
    expect((revokePayload.session_version ?? 0) >= 2).toBeTruthy();

    let oldTokenRejected = false;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const oldTokenRes = await request.get("/api/billing/invoices", {
        headers: authHeaders(accessToken),
      });
      if (oldTokenRes.status() === 401) {
        oldTokenRejected = true;
        break;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 250);
      });
    }

    expect(oldTokenRejected).toBeTruthy();

    const freshSignIn = await signInWithPassword(user?.email ?? "", user?.password ?? "");
    const freshToken = freshSignIn.accessToken;

    const freshTokenRes = await request.get("/api/billing/invoices", {
      headers: authHeaders(freshToken),
    });
    expect(freshTokenRes.ok()).toBeTruthy();
  });
});
