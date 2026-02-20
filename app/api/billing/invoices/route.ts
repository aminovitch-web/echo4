import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const runtime = "nodejs";

type BillingInvoiceRow = {
  id: string;
  provider_invoice_id: string | null;
  amount_due_cents: number | null;
  amount_paid_cents: number | null;
  currency: string | null;
  status: string | null;
  period_start: string | null;
  period_end: string | null;
  hosted_invoice_url: string | null;
  invoice_pdf_url: string | null;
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

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const adminClient = getSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("billing_invoices")
      .select(
        "id, provider_invoice_id, amount_due_cents, amount_paid_cents, currency, status, period_start, period_end, hosted_invoice_url, invoice_pdf_url, created_at"
      )
      .eq("user_id", user.id)
      .order("period_start", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      if (isMissingRelationError(error)) {
        return NextResponse.json({ invoices: [] });
      }

      throw error;
    }

    const rows = ((data as BillingInvoiceRow[] | null) ?? []).map((row) => ({
      id: row.id,
      provider_invoice_id: row.provider_invoice_id,
      amount_due_cents:
        typeof row.amount_due_cents === "number" ? row.amount_due_cents : null,
      amount_paid_cents:
        typeof row.amount_paid_cents === "number" ? row.amount_paid_cents : null,
      currency: typeof row.currency === "string" ? row.currency : null,
      status: typeof row.status === "string" ? row.status : null,
      period_start: typeof row.period_start === "string" ? row.period_start : null,
      period_end: typeof row.period_end === "string" ? row.period_end : null,
      hosted_invoice_url:
        typeof row.hosted_invoice_url === "string" ? row.hosted_invoice_url : null,
      invoice_pdf_url:
        typeof row.invoice_pdf_url === "string" ? row.invoice_pdf_url : null,
      created_at: typeof row.created_at === "string" ? row.created_at : null,
    }));

    return NextResponse.json({ invoices: rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load billing invoices.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

