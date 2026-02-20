import { expect, test } from "@playwright/test";
import { e2eEnv, mutationSkipReason } from "./helpers/env";
import {
  adminClient,
  createConfirmedUser,
  deleteUserById,
  getLatestLedgerEntry,
  getTotalCredits,
  signInWithPassword,
  upsertProfileCredits,
} from "./helpers/supabase";

test.describe("Credits decrement and account deletion", () => {
  test.skip(!e2eEnv.allowMutation, mutationSkipReason);
  test.describe.configure({ mode: "serial" });

  const cleanupUserIds = new Set<string>();

  test.afterAll(async () => {
    for (const userId of cleanupUserIds) {
      await deleteUserById(userId);
    }
  });

  test("audited credit decrement updates balance and ledger", async () => {
    const user = await createConfirmedUser({
      metadata: {
        scenario: "credit-decrement",
      },
    });
    cleanupUserIds.add(user.id);

    await upsertProfileCredits(user.id, 12);
    const beforeCredits = await getTotalCredits(user.id);
    expect(beforeCredits).toBeGreaterThanOrEqual(12);

    const { data, error } = await adminClient.rpc("consume_user_credits_fifo_audited", {
      p_user_id: user.id,
      p_amount: 3,
      p_operation: "credit_debit",
      p_reason: "e2e_usage_debit",
      p_source: "e2e.test",
      p_metadata: {
        scenario: "credit-decrement",
      },
    });

    if (error) {
      throw error;
    }

    const row = Array.isArray(data)
      ? ((data[0] as { allowed?: boolean; credits_remaining?: number }) ?? null)
      : ((data as { allowed?: boolean; credits_remaining?: number }) ?? null);

    if (row && typeof row.allowed === "boolean") {
      expect(row.allowed).toBe(true);
    }

    const afterCredits = await getTotalCredits(user.id);
    expect(afterCredits).toBe(beforeCredits - 3);

    const latestLedger = await getLatestLedgerEntry(user.id);
    expect(latestLedger?.operation).toBe("credit_debit");
    expect(latestLedger?.reason).toBe("e2e_usage_debit");
    expect(latestLedger?.balance_after).toBe(afterCredits);
  });

  test("account deletion endpoint purges auth user and writes legal archive", async ({
    request,
  }) => {
    const user = await createConfirmedUser({
      metadata: {
        scenario: "account-delete",
      },
    });
    cleanupUserIds.add(user.id);

    const { accessToken } = await signInWithPassword(user.email, user.password);

    const invalidRes = await request.post("/api/account/delete", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        confirmation_text: "NOPE",
      },
    });
    expect(invalidRes.status()).toBe(400);

    const deleteRes = await request.post("/api/account/delete", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: {
        confirmation_text: "DELETE",
      },
    });
    expect(deleteRes.ok()).toBeTruthy();

    const deletePayload = (await deleteRes.json()) as {
      deleted?: boolean;
      archive_id?: string | null;
      error?: string;
    };

    expect(deletePayload.deleted).toBe(true);
    expect(typeof deletePayload.archive_id).toBe("string");

    const { data: authLookup } = await adminClient.auth.admin.getUserById(user.id);
    expect(authLookup.user).toBeNull();

    const { data: archiveData, error: archiveError } = await adminClient
      .from("user_data_erasure_archives")
      .select("id, user_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (archiveError) {
      throw archiveError;
    }

    expect(archiveData?.id).toBeTruthy();
    expect(archiveData?.user_id).toBe(user.id);

    cleanupUserIds.delete(user.id);
  });
});
