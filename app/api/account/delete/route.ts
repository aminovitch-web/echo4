import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getStripeClient } from "@/lib/server/stripe";
import { safeLogSystemEvent } from "@/lib/server/admin-observability";

export const runtime = "nodejs";

const CANCELLABLE_SUBSCRIPTION_STATUSES = new Set([
  "trialing",
  "active",
  "past_due",
  "incomplete",
  "unpaid",
]);

type DeleteAccountBody = {
  confirmation_text?: unknown;
};

type UserSubscriptionRow = {
  status: string | null;
  stripe_subscription_id: string | null;
  provider: string | null;
};

const normalizeConfirmationText = (value: unknown) =>
  typeof value === "string" ? value.trim().toUpperCase() : "";

export async function POST(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "account.delete",
      userId: user.id,
      userLimit: 2,
      ipLimit: 8,
      windowSeconds: 600,
      errorMessage: "Too many account deletion attempts. Try again later.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let body: DeleteAccountBody;
    try {
      body = (await request.json()) as DeleteAccountBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    if (normalizeConfirmationText(body.confirmation_text) !== "DELETE") {
      return NextResponse.json(
        { error: 'Type "DELETE" to confirm account deletion.' },
        { status: 400 }
      );
    }

    const adminClient = getSupabaseAdminClient();

    const { data: subscriptionsData, error: subscriptionsError } = await adminClient
      .from("user_subscriptions")
      .select("status, stripe_subscription_id, provider")
      .eq("user_id", user.id);

    if (subscriptionsError) {
      throw new Error(subscriptionsError.message);
    }

    const stripeSubscriptionIds = [
      ...new Set(
        (((subscriptionsData as UserSubscriptionRow[] | null) ?? [])
          .filter(
            (row) =>
              row.provider === "stripe" &&
              typeof row.stripe_subscription_id === "string" &&
              row.stripe_subscription_id.trim().length > 0 &&
              (typeof row.status !== "string" ||
                CANCELLABLE_SUBSCRIPTION_STATUSES.has(row.status))
          )
          .map((row) => row.stripe_subscription_id as string))
      ),
    ];

    if (stripeSubscriptionIds.length > 0) {
      const stripe = getStripeClient();

      for (const stripeSubscriptionId of stripeSubscriptionIds) {
        try {
          const current = await stripe.subscriptions.retrieve(stripeSubscriptionId);
          if (current.status !== "canceled" && current.status !== "incomplete_expired") {
            await stripe.subscriptions.cancel(stripeSubscriptionId, {
              prorate: false,
              invoice_now: false,
            });
          }
        } catch (stripeCancelError) {
          if (
            stripeCancelError &&
            typeof stripeCancelError === "object" &&
            "code" in stripeCancelError &&
            (stripeCancelError as { code?: string }).code === "resource_missing"
          ) {
            continue;
          }
          const messageText =
            stripeCancelError instanceof Error
              ? stripeCancelError.message
              : `Failed to cancel Stripe subscription ${stripeSubscriptionId}.`;
          throw new Error(messageText);
        }
      }
    }

    const { data: archiveId, error: archiveError } = await adminClient.rpc(
      "archive_and_purge_user_data",
      {
        p_user_id: user.id,
        p_user_email: user.email ?? null,
        p_reason: "user_requested",
      }
    );

    if (archiveError) {
      throw new Error(archiveError.message);
    }

    const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(user.id);
    if (deleteUserError) {
      throw new Error(deleteUserError.message);
    }

    void safeLogSystemEvent({
      eventType: "account_deleted",
      severity: "warning",
      userId: null,
      actorUserId: null,
      route: "api/account/delete",
      payload: {
        deleted_user_id: user.id,
        archive_id: typeof archiveId === "string" ? archiveId : null,
      },
    });

    return NextResponse.json({
      deleted: true,
      archive_id: typeof archiveId === "string" ? archiveId : null,
    });
  } catch (error) {
    void safeLogSystemEvent({
      eventType: "account_delete_error",
      severity: "error",
      route: "api/account/delete",
      payload: {
        error: error instanceof Error ? error.message : String(error),
      },
    });
    const message =
      error instanceof Error ? error.message : "Failed to delete account.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
