import { expect, test } from "@playwright/test";

const expectStatusOneOf = (status: number, expected: number[], context: string) => {
  expect(
    expected.includes(status),
    `${context}: received ${status}, expected one of ${expected.join(", ")}`
  ).toBeTruthy();
};

test.describe("Authorization coverage", () => {
  test("user-protected routes enforce authentication", async ({ request }) => {
    expectStatusOneOf(
      (await request.get("/api/chat/access")).status(),
      [401, 503],
      "/api/chat/access without auth"
    );
    expect((await request.get("/api/billing/invoices")).status()).toBe(401);
    expect((await request.get("/api/billing/credit-ledger")).status()).toBe(401);
    expect((await request.post("/api/stripe/checkout", { data: {} })).status()).toBe(401);
    expect((await request.post("/api/credits/checkout", { data: {} })).status()).toBe(401);
    expect((await request.post("/api/stripe/portal", { data: {} })).status()).toBe(401);
    expect((await request.get("/api/stripe/subscription")).status()).toBe(401);
    expect((await request.post("/api/stripe/subscription")).status()).toBe(401);
    expect((await request.patch("/api/stripe/subscription")).status()).toBe(401);
    expect((await request.post("/api/account/delete", { data: {} })).status()).toBe(401);

    expect((await request.get("/api/memory/items")).status()).toBe(401);
    expect((await request.post("/api/memory/rebuild", { data: {} })).status()).toBe(401);
    expect((await request.delete("/api/memory/items")).status()).toBe(401);
    expect((await request.patch("/api/memory/items/fake-id", { data: {} })).status()).toBe(401);
    expect((await request.delete("/api/memory/items/fake-id")).status()).toBe(401);
    expect((await request.post("/api/memory/items/fake-id/accept")).status()).toBe(401);
    expect((await request.post("/api/memory/items/fake-id/reject")).status()).toBe(401);
  });

  test("admin-protected routes enforce admin session and role", async ({ request }) => {
    expect((await request.get("/api/admin/session")).status()).toBe(401);
    expect((await request.delete("/api/admin/session")).status()).toBe(200);

    expect((await request.get("/api/admin/dashboard")).status()).toBe(401);
    expect((await request.get("/api/admin/revenue")).status()).toBe(401);
    expect((await request.get("/api/admin/monitoring")).status()).toBe(401);
    expect((await request.get("/api/admin/users")).status()).toBe(401);
    expect((await request.get("/api/admin/users/fake-id")).status()).toBe(401);
    expect((await request.post("/api/admin/users/fake-id/actions", { data: {} })).status()).toBe(
      401
    );
    expect((await request.get("/api/admin/ledger")).status()).toBe(401);
    expect((await request.get("/api/admin/logs?mode=counts")).status()).toBe(401);
    expect((await request.get("/api/admin/security")).status()).toBe(401);
    expect((await request.get("/api/admin/system-settings")).status()).toBe(401);
    expect((await request.put("/api/admin/system-settings", { data: {} })).status()).toBe(401);
    expect((await request.post("/api/admin/system-tools", { data: {} })).status()).toBe(401);
    expect((await request.get("/api/admin/ai-settings")).status()).toBe(401);
    expect((await request.put("/api/admin/ai-settings", { data: {} })).status()).toBe(401);
  });
});
