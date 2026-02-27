import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import {
  clearStripeCustomerIdForUser,
  isStripeMissingCustomerError,
} from "@/lib/server/stripe-customers";
import { getStripeClient } from "@/lib/server/stripe";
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

type StripeCustomerIdRow = {
  stripe_customer_id: string | null;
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

const toIsoFromUnix = (value: number | null | undefined) => {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return null;
  }

  return new Date(value * 1000).toISOString();
};

const getStringValue = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const getStripeObjectId = (value: unknown) => {
  const direct = getStringValue(value);
  if (direct) {
    return direct;
  }

  if (!value || typeof value !== "object") {
    return null;
  }

  const nestedId = "id" in value ? (value as { id?: unknown }).id : null;
  return getStringValue(nestedId);
};

const getInvoicePeriod = (invoice: Stripe.Invoice) => {
  const fromTopLevelStart = toIsoFromUnix(
    (invoice as { period_start?: number | null }).period_start ?? null
  );
  const fromTopLevelEnd = toIsoFromUnix(
    (invoice as { period_end?: number | null }).period_end ?? null
  );

  if (fromTopLevelStart || fromTopLevelEnd) {
    return {
      periodStart: fromTopLevelStart,
      periodEnd: fromTopLevelEnd,
    };
  }

  const firstLine = invoice.lines.data[0];
  return {
    periodStart: toIsoFromUnix(firstLine?.period?.start),
    periodEnd: toIsoFromUnix(firstLine?.period?.end),
  };
};

const normalizeInvoiceRows = (data: BillingInvoiceRow[] | null) =>
  (data ?? []).map((row) => ({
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

const fetchLocalInvoices = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("billing_invoices")
    .select(
      "id, provider_invoice_id, amount_due_cents, amount_paid_cents, currency, status, period_start, period_end, hosted_invoice_url, invoice_pdf_url, created_at"
    )
    .eq("user_id", userId)
    .order("period_start", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(100);

  return {
    data: data as BillingInvoiceRow[] | null,
    error,
  };
};

const getStripeCustomerIds = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient
    .from("user_subscriptions")
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .not("stripe_customer_id", "is", null)
    .order("updated_at", { ascending: false })
    .limit(10);

  if (error) {
    throw error;
  }

  const rows = (data as StripeCustomerIdRow[] | null) ?? [];
  const uniqueIds = new Set<string>();

  for (const row of rows) {
    const customerId =
      typeof row.stripe_customer_id === "string"
        ? row.stripe_customer_id.trim()
        : "";
    if (customerId.length > 0) {
      uniqueIds.add(customerId);
    }
  }

  return [...uniqueIds];
};

const syncInvoicesFromStripe = async (userId: string) => {
  const stripeCustomerIds = await getStripeCustomerIds(userId);
  if (stripeCustomerIds.length === 0) {
    return;
  }

  let stripe: Stripe;
  try {
    stripe = getStripeClient();
  } catch {
    return;
  }

  const adminClient = getSupabaseAdminClient();

  for (const customerId of stripeCustomerIds) {
    let stripeInvoices: Stripe.ApiList<Stripe.Invoice>;
    try {
      stripeInvoices = await stripe.invoices.list({
        customer: customerId,
        limit: 100,
      });
    } catch (error) {
      if (!isStripeMissingCustomerError(error)) {
        throw error;
      }

      await clearStripeCustomerIdForUser(userId, customerId);
      continue;
    }

    if (!Array.isArray(stripeInvoices.data) || stripeInvoices.data.length === 0) {
      continue;
    }

    const upsertRows = stripeInvoices.data.map((invoice) => {
      const period = getInvoicePeriod(invoice);
      const amountDueCents =
        typeof invoice.amount_due === "number" && Number.isFinite(invoice.amount_due)
          ? Math.max(0, Math.floor(invoice.amount_due))
          : 0;
      const amountPaidCents =
        typeof invoice.amount_paid === "number" && Number.isFinite(invoice.amount_paid)
          ? Math.max(0, Math.floor(invoice.amount_paid))
          : 0;
      const currency =
        typeof invoice.currency === "string" && invoice.currency.trim().length > 0
          ? invoice.currency.trim().toLowerCase()
          : "eur";
      const status =
        typeof invoice.status === "string" && invoice.status.trim().length > 0
          ? invoice.status.trim()
          : "open";
      const createdAt = toIsoFromUnix(invoice.created);

      return {
        user_id: userId,
        provider_invoice_id: invoice.id,
        provider_subscription_id: getStripeObjectId(
          (invoice as { subscription?: unknown }).subscription
        ),
        amount_due_cents: amountDueCents,
        amount_paid_cents: amountPaidCents,
        currency,
        status,
        period_start: period.periodStart,
        period_end: period.periodEnd,
        hosted_invoice_url: getStringValue(invoice.hosted_invoice_url),
        invoice_pdf_url: getStringValue(invoice.invoice_pdf),
        ...(createdAt ? { created_at: createdAt } : {}),
      };
    });

    const { error } = await adminClient
      .from("billing_invoices")
      .upsert(upsertRows, { onConflict: "provider_invoice_id" });

    if (error && !isMissingRelationError(error)) {
      throw error;
    }
  }
};

export async function GET(request: Request) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const url = new URL(request.url);
    const forceSync =
      url.searchParams.get("sync") === "1" ||
      url.searchParams.get("sync") === "true";

    const initialFetch = await fetchLocalInvoices(user.id);
    let data = initialFetch.data;
    const { error } = initialFetch;

    if (error) {
      if (isMissingRelationError(error)) {
        return NextResponse.json({ invoices: [] });
      }

      throw error;
    }

    const shouldAutoSync = forceSync || ((data ?? []).length === 0);
    if (shouldAutoSync) {
      try {
        await syncInvoicesFromStripe(user.id);
        const refreshed = await fetchLocalInvoices(user.id);
        if (!refreshed.error) {
          data = refreshed.data;
        } else if (!isMissingRelationError(refreshed.error)) {
          throw refreshed.error;
        }
      } catch (syncError) {
        console.error("Failed to sync invoices from Stripe", syncError);
      }
    }

    const rows = normalizeInvoiceRows(data as BillingInvoiceRow[] | null);

    return NextResponse.json({ invoices: rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load billing invoices.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
