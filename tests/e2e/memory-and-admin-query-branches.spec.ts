import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  buildRandomEmail,
  buildRandomPassword,
  createConfirmedUser,
  deleteUserById,
  ensureSuperAdminRole,
  signInWithPassword,
} from "./helpers/supabase";

const authHeaders = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
});

const expectStatusOneOf = (status: number, expected: number[], context: string) => {
  expect(
    expected.includes(status),
    `${context}: received ${status}, expected one of ${expected.join(", ")}`
  ).toBeTruthy();
};

const assertMemoryRouteStatus = async (response: APIResponse, context: string) => {
  const status = response.status();
  expectStatusOneOf(status, [404, 500], context);

  if (status === 500) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    expect((payload.error ?? "").toLowerCase()).toContain("memory");
  }
};

test.describe("Memory and admin query branch coverage", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();
  let userAccessToken = "";
  let adminAccessToken = "";
  let targetUserId = "";

  const openAdminSession = async (request: APIRequestContext) => {
    const res = await request.post("/api/admin/session", {
      headers: {
        Authorization: `Bearer ${adminAccessToken}`,
      },
    });
    expect(res.ok()).toBeTruthy();
  };

  test.beforeAll(async () => {
    const user = await createConfirmedUser({
      email: buildRandomEmail("e2e-memory-branches-user"),
      password: buildRandomPassword(),
      metadata: { scenario: "memory-branches-user" },
    });
    cleanupUserIds.add(user.id);
    targetUserId = user.id;
    userAccessToken = (await signInWithPassword(user.email, user.password)).accessToken;

    const adminUser = await createConfirmedUser({
      email: buildRandomEmail("e2e-memory-branches-admin"),
      password: buildRandomPassword(),
      metadata: { scenario: "memory-branches-admin" },
    });
    await ensureSuperAdminRole(adminUser.id);
    adminAccessToken = (await signInWithPassword(adminUser.email, adminUser.password)).accessToken;
    // Keep admin user to avoid immutable admin logs FK restrictions.
  });

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("memory patch requires memory_text", async ({ request }) => {
    const itemId = randomUUID();
    const res = await request.patch(`/api/memory/items/${itemId}`, {
      headers: authHeaders(userAccessToken),
      data: {
        category: "preference",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("memory_text");
  });

  test("memory patch rejects oversized memory_text", async ({ request }) => {
    const itemId = randomUUID();
    const res = await request.patch(`/api/memory/items/${itemId}`, {
      headers: authHeaders(userAccessToken),
      data: {
        memory_text: "x".repeat(5000),
        category: "preference",
      },
    });
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("memory_text");
  });

  test("memory patch valid payload on unknown id returns not-found style status", async ({
    request,
  }) => {
    const itemId = randomUUID();
    await assertMemoryRouteStatus(
      await request.patch(`/api/memory/items/${itemId}`, {
        headers: authHeaders(userAccessToken),
        data: {
          memory_text: "Remember that I prefer concise answers.",
          category: "preference",
        },
      }),
      "PATCH /api/memory/items/[id]"
    );
  });

  test("memory delete unknown id returns not-found style status", async ({ request }) => {
    const itemId = randomUUID();
    await assertMemoryRouteStatus(
      await request.delete(`/api/memory/items/${itemId}`, {
        headers: authHeaders(userAccessToken),
      }),
      "DELETE /api/memory/items/[id]"
    );
  });

  test("memory accept unknown id returns not-found style status", async ({ request }) => {
    const itemId = randomUUID();
    await assertMemoryRouteStatus(
      await request.post(`/api/memory/items/${itemId}/accept`, {
        headers: authHeaders(userAccessToken),
      }),
      "POST /api/memory/items/[id]/accept"
    );
  });

  test("memory reject unknown id returns not-found style status", async ({ request }) => {
    const itemId = randomUUID();
    await assertMemoryRouteStatus(
      await request.post(`/api/memory/items/${itemId}/reject`, {
        headers: authHeaders(userAccessToken),
      }),
      "POST /api/memory/items/[id]/reject"
    );
  });

  test("admin logs requires section when mode is not counts", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.get("/api/admin/logs");
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("Invalid or missing `section`");
  });

  test("admin logs rejects invalid section name", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.get("/api/admin/logs?section=invalid_section&page=1&limit=10");
    expect(res.status()).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error ?? "").toContain("Invalid or missing `section`");
  });

  test("admin security accepts filter params and pagination", async ({ request }) => {
    await openAdminSession(request);
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    const res = await request.get(
      `/api/admin/security?user_id=${targetUserId}&event_type=token_refresh&ip=127.0.0.1&date_from=${encodeURIComponent(from)}&date_to=${encodeURIComponent(to)}&page=1&per_page=25`
    );
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as {
      page?: number;
      per_page?: number;
      rows?: unknown[];
    };
    expect(payload.page).toBe(1);
    expect(payload.per_page).toBe(25);
    expect(Array.isArray(payload.rows)).toBeTruthy();
  });

  test("admin users endpoint tolerates invalid pagination values", async ({ request }) => {
    await openAdminSession(request);
    const res = await request.get("/api/admin/users?page=-5&per_page=0&search=&plan=&status=");
    expect(res.ok()).toBeTruthy();
    const payload = (await res.json()) as { rows?: unknown[] };
    expect(Array.isArray(payload.rows)).toBeTruthy();
  });
});

