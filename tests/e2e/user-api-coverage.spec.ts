import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";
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

const assertOneOfStatuses = (
  status: number,
  allowed: number[],
  message: string
) => {
  expect(
    allowed.includes(status),
    `${message} (received ${status}, expected one of ${allowed.join(", ")})`
  ).toBeTruthy();
};

const assertMemoryRouteStatus = async (response: APIResponse) => {
  const status = response.status();
  assertOneOfStatuses(
    status,
    [200, 404, 500],
    "Unexpected memory route status"
  );

  if (status === 500) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    expect((payload.error ?? "").toLowerCase()).toContain("memory");
  }
};

test.describe("User API full-surface coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("core authenticated user APIs return valid contracts", async ({ request }) => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-user-core"),
      password: buildRandomPassword(),
      metadata: {
        scenario: "user-api-core",
      },
    });
    cleanupUserIds.add(user.id);

    const { accessToken } = await signInWithPassword(user.email, user.password);

    const accessRes = await request.get("/api/chat/access", {
      headers: authHeaders(accessToken),
    });
    assertOneOfStatuses(accessRes.status(), [200, 503], "Unexpected /api/chat/access status");
    const accessPayload = (await accessRes.json().catch(() => ({}))) as {
      allowed?: boolean;
      reason?: string | null;
      code?: string;
    };
    if (accessRes.status() === 200) {
      expect(typeof accessPayload.allowed).toBe("boolean");
    } else {
      expect(accessPayload.code).toBe("AI_REQUESTS_DISABLED");
    }

    const invoicesRes = await request.get("/api/billing/invoices", {
      headers: authHeaders(accessToken),
    });
    expect(invoicesRes.ok()).toBeTruthy();
    const invoicesPayload = (await invoicesRes.json()) as { invoices?: unknown[] };
    expect(Array.isArray(invoicesPayload.invoices)).toBeTruthy();

    const ledgerRes = await request.get("/api/billing/credit-ledger?limit=10", {
      headers: authHeaders(accessToken),
    });
    expect(ledgerRes.ok()).toBeTruthy();
    const ledgerPayload = (await ledgerRes.json()) as { entries?: unknown[] };
    expect(Array.isArray(ledgerPayload.entries)).toBeTruthy();

    const usageAnalyticsRes = await request.get("/api/billing/usage-analytics?preset=30d", {
      headers: authHeaders(accessToken),
    });
    expect(usageAnalyticsRes.ok()).toBeTruthy();
    const usageAnalyticsPayload = (await usageAnalyticsRes.json()) as {
      series?: unknown[];
      kpis?: Record<string, unknown>;
    };
    expect(Array.isArray(usageAnalyticsPayload.series)).toBeTruthy();
    expect(typeof usageAnalyticsPayload.kpis).toBe("object");

    const missingInvoicePdfRes = await request.get(
      `/api/billing/invoices/${randomUUID()}/pdf`,
      {
        headers: authHeaders(accessToken),
      }
    );
    expect(missingInvoicePdfRes.status()).toBe(404);

    const subscriptionStateRes = await request.get("/api/stripe/subscription", {
      headers: authHeaders(accessToken),
    });
    expect(subscriptionStateRes.ok()).toBeTruthy();

    const cancelRes = await request.post("/api/stripe/subscription", {
      headers: authHeaders(accessToken),
    });
    assertOneOfStatuses(
      cancelRes.status(),
      [404],
      "Unexpected /api/stripe/subscription POST status"
    );

    const resumeRes = await request.patch("/api/stripe/subscription", {
      headers: authHeaders(accessToken),
    });
    assertOneOfStatuses(
      resumeRes.status(),
      [404],
      "Unexpected /api/stripe/subscription PATCH status"
    );

    const portalRes = await request.post("/api/stripe/portal", {
      headers: authHeaders(accessToken),
    });
    assertOneOfStatuses(
      portalRes.status(),
      [400, 404],
      "Unexpected /api/stripe/portal status"
    );

    const roleRes = await request.get("/api/admin/role", {
      headers: authHeaders(accessToken),
    });
    expect(roleRes.ok()).toBeTruthy();
    const rolePayload = (await roleRes.json()) as {
      role?: string | null;
      is_admin?: boolean;
      is_super_admin?: boolean;
    };
    expect(rolePayload.role ?? null).toBeNull();
    expect(rolePayload.is_admin).toBe(false);
    expect(rolePayload.is_super_admin).toBe(false);

    const securityEventRes = await request.post("/api/security/events", {
      headers: authHeaders(accessToken),
      data: {
        event_type: "token_refresh",
        metadata: { source: "e2e-user-core" },
      },
    });
    expect(securityEventRes.ok()).toBeTruthy();

    const invalidSecurityEventRes = await request.post("/api/security/events", {
      headers: authHeaders(accessToken),
      data: {
        event_type: "not_valid",
      },
    });
    expect(invalidSecurityEventRes.status()).toBe(400);
  });

  test("memory API endpoints are covered (including item-level routes)", async ({
    request,
  }) => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-user-memory"),
      password: buildRandomPassword(),
      metadata: {
        scenario: "user-api-memory",
      },
    });
    cleanupUserIds.add(user.id);

    const { accessToken } = await signInWithPassword(user.email, user.password);
    const headers = authHeaders(accessToken);
    const randomItemId = randomUUID();

    await assertMemoryRouteStatus(await request.get("/api/memory/items", { headers }));
    await assertMemoryRouteStatus(await request.post("/api/memory/rebuild", { headers }));
    await assertMemoryRouteStatus(await request.delete("/api/memory/items", { headers }));

    await assertMemoryRouteStatus(
      await request.patch(`/api/memory/items/${randomItemId}`, {
        headers,
        data: {
          memory_text: "Remember this preference",
          category: "preference",
        },
      })
    );
    await assertMemoryRouteStatus(
      await request.delete(`/api/memory/items/${randomItemId}`, {
        headers,
      })
    );
    await assertMemoryRouteStatus(
      await request.post(`/api/memory/items/${randomItemId}/accept`, {
        headers,
      })
    );
    await assertMemoryRouteStatus(
      await request.post(`/api/memory/items/${randomItemId}/reject`, {
        headers,
      })
    );
  });

  test("chat/transcribe validation branches are covered without external AI calls", async ({
    request,
  }) => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-user-chat"),
      password: buildRandomPassword(),
      metadata: {
        scenario: "user-api-chat-validation",
      },
    });
    cleanupUserIds.add(user.id);

    const { accessToken } = await signInWithPassword(user.email, user.password);
    const headers = authHeaders(accessToken);

    const chatValidationRes = await request.post("/api/chat", {
      headers,
      data: { message: "" },
    });
    expect(chatValidationRes.status()).toBe(400);

    const editValidationRes = await request.post("/api/chat/edit", {
      headers,
      data: {},
    });
    expect(editValidationRes.status()).toBe(400);

    const transcribeRes = await request.post("/api/transcribe", {
      headers,
      data: {},
    });
    assertOneOfStatuses(
      transcribeRes.status(),
      [400, 402, 403, 429],
      "Unexpected /api/transcribe status"
    );
  });
});
