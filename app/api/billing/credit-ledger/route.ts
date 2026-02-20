import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type CreditLedgerRow = {
  id: number;
  operation: string | null;
  reason: string | null;
  source: string | null;
  credits_delta: number | null;
  balance_before: number | null;
  balance_after: number | null;
  stripe_event_id: string | null;
  stripe_reference: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
};

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code === "42P01" || maybeError.code === "PGRST205") {
    return true;
  }

  const errorText = [
    maybeError.message ?? "",
    maybeError.details ?? "",
    maybeError.hint ?? "",
  ]
    .join(" ")
    .toLowerCase();

  return (
    (errorText.includes("relation") && errorText.includes("does not exist")) ||
    (errorText.includes("could not find the table") &&
      errorText.includes("schema cache"))
  );
};

const parseLimit = (request: Request) => {
  const url = new URL(request.url);
  const rawLimit = url.searchParams.get("limit");
  const parsed = rawLimit ? Number.parseInt(rawLimit, 10) : 50;

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 50;
  }

  return Math.min(parsed, 200);
};

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const adminClient = getSupabaseAdminClient();
    const limit = parseLimit(request);

    const { data, error } = await adminClient
      .from("credit_ledger")
      .select(
        "id, operation, reason, source, credits_delta, balance_before, balance_after, stripe_event_id, stripe_reference, metadata, created_at"
      )
      .eq("user_id", user.id)
      .order("id", { ascending: false })
      .limit(limit);

    if (error) {
      if (isMissingRelationError(error)) {
        return NextResponse.json({ entries: [] });
      }
      throw error;
    }

    const entries = ((data as CreditLedgerRow[] | null) ?? []).map((row) => ({
      id: typeof row.id === "number" ? row.id : null,
      operation: typeof row.operation === "string" ? row.operation : null,
      reason: typeof row.reason === "string" ? row.reason : null,
      source: typeof row.source === "string" ? row.source : null,
      credits_delta:
        typeof row.credits_delta === "number" ? Math.trunc(row.credits_delta) : null,
      balance_before:
        typeof row.balance_before === "number" ? Math.trunc(row.balance_before) : null,
      balance_after:
        typeof row.balance_after === "number" ? Math.trunc(row.balance_after) : null,
      stripe_event_id:
        typeof row.stripe_event_id === "string" ? row.stripe_event_id : null,
      stripe_reference:
        typeof row.stripe_reference === "string" ? row.stripe_reference : null,
      metadata:
        row.metadata && typeof row.metadata === "object" ? row.metadata : {},
      created_at: typeof row.created_at === "string" ? row.created_at : null,
    }));

    return NextResponse.json({ entries });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load credit ledger.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

