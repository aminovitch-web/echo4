import { NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/server/auth";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getStripeClient } from "@/lib/server/stripe";

export const runtime = "nodejs";

type InvoicePdfRow = {
  id: string;
  provider_invoice_id: string | null;
  invoice_pdf_url: string | null;
  hosted_invoice_url: string | null;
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

const toTrimmedString = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const resolvePdfUrl = async (row: InvoicePdfRow) => {
  const fromDatabase = toTrimmedString(row.invoice_pdf_url);
  if (fromDatabase) {
    return {
      pdfUrl: fromDatabase,
      hostedUrl: toTrimmedString(row.hosted_invoice_url),
      source: "db" as const,
    };
  }

  const providerInvoiceId = toTrimmedString(row.provider_invoice_id);
  if (!providerInvoiceId) {
    return {
      pdfUrl: null,
      hostedUrl: toTrimmedString(row.hosted_invoice_url),
      source: "none" as const,
    };
  }

  try {
    const stripe = getStripeClient();
    const stripeInvoice = await stripe.invoices.retrieve(providerInvoiceId);

    return {
      pdfUrl: toTrimmedString(stripeInvoice.invoice_pdf),
      hostedUrl: toTrimmedString(stripeInvoice.hosted_invoice_url),
      source: "stripe" as const,
    };
  } catch {
    return {
      pdfUrl: null,
      hostedUrl: toTrimmedString(row.hosted_invoice_url),
      source: "none" as const,
    };
  }
};

const sanitizeFileName = (value: string) =>
  value.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-");

export async function GET(
  request: Request,
  context: { params: { invoiceId: string } | Promise<{ invoiceId: string }> }
) {
  try {
    const { user } = await getAuthenticatedUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const resolvedParams = await context.params;
    const invoiceId = toTrimmedString(resolvedParams?.invoiceId);
    if (!invoiceId) {
      return NextResponse.json({ error: "Invalid invoice id." }, { status: 400 });
    }

    const adminClient = getSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("billing_invoices")
      .select("id, provider_invoice_id, invoice_pdf_url, hosted_invoice_url")
      .eq("id", invoiceId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        return NextResponse.json(
          { error: "Invoice history is not available on this environment." },
          { status: 404 }
        );
      }
      throw error;
    }

    const row = (data as InvoicePdfRow | null) ?? null;
    if (!row) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const resolved = await resolvePdfUrl(row);
    const pdfUrl = resolved.pdfUrl;

    if (!pdfUrl) {
      return NextResponse.json(
        {
          error: "PDF is not available for this invoice yet.",
          hosted_invoice_url: resolved.hostedUrl,
        },
        { status: 404 }
      );
    }

    if (resolved.source === "stripe") {
      const { error: updateError } = await adminClient
        .from("billing_invoices")
        .update({
          invoice_pdf_url: pdfUrl,
          hosted_invoice_url: resolved.hostedUrl,
        })
        .eq("id", row.id)
        .eq("user_id", user.id);

      if (updateError && !isMissingRelationError(updateError)) {
        console.error("Failed to persist resolved invoice PDF URL", updateError);
      }
    }

    const upstreamResponse = await fetch(pdfUrl, {
      method: "GET",
      cache: "no-store",
    });

    if (!upstreamResponse.ok) {
      return NextResponse.json(
        { error: "Unable to download invoice PDF." },
        { status: 502 }
      );
    }

    const fileBytes = await upstreamResponse.arrayBuffer();
    const contentType =
      upstreamResponse.headers.get("content-type") ?? "application/pdf";
    const baseFileName = sanitizeFileName(
      row.provider_invoice_id ?? row.id ?? "invoice"
    );

    return new NextResponse(fileBytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${baseFileName}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to download invoice PDF.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
