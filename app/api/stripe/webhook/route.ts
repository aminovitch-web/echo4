import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { applyPlanMonthlyCredits, grantCreditPackPurchase } from "@/lib/server/billing";
import {
  sendCreditPackReceiptEmail,
  sendSubscriptionReceiptEmail,
} from "@/lib/server/billing-email";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import { safeLogSystemEvent } from "@/lib/server/admin-observability";
import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { getStripeClient, getStripeWebhookSecret } from "@/lib/server/stripe";
import { createStripeDisabledResponse, getSystemSettings } from "@/lib/server/system-settings";

export const runtime = "nodejs";

type UpsertSubscriptionInput = {
  userId: string;
  planId: string;
  status: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
};

type PlanDetails = {
  id: string;
  displayName: string | null;
  priceCents: number | null;
  currency: string | null;
};

type CreditPackDetails = {
  id: string;
  name: string | null;
  priceCents: number | null;
  currency: string | null;
};

type WebhookEventStatus = "processing" | "processed" | "failed";

type WebhookEventRow = {
  event_id: string;
  status: WebhookEventStatus;
  attempt_count: number | null;
  updated_at: string | null;
};

type StripeWebhookClaimResult = "claimed" | "already_processed" | "in_progress";

const STRIPE_WEBHOOK_PROCESSING_STALE_MS = 10 * 60 * 1000;
const MAX_WEBHOOK_ERROR_MESSAGE_LENGTH = 1500;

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

const truncateErrorMessage = (message: string) =>
  message.slice(0, MAX_WEBHOOK_ERROR_MESSAGE_LENGTH);

const getWebhookErrorMessage = (error: unknown) => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return truncateErrorMessage(error.message.trim());
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return truncateErrorMessage(error.trim());
  }

  if (error && typeof error === "object") {
    const maybeError = error as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
      hint?: unknown;
    };

    const structuredParts = [
      typeof maybeError.code === "string" ? `code=${maybeError.code}` : null,
      typeof maybeError.message === "string" && maybeError.message.trim().length > 0
        ? maybeError.message.trim()
        : null,
      typeof maybeError.details === "string" && maybeError.details.trim().length > 0
        ? `details=${maybeError.details.trim()}`
        : null,
      typeof maybeError.hint === "string" && maybeError.hint.trim().length > 0
        ? `hint=${maybeError.hint.trim()}`
        : null,
    ].filter((part): part is string => part !== null);

    if (structuredParts.length > 0) {
      return truncateErrorMessage(structuredParts.join(" | "));
    }

    try {
      const serialized = JSON.stringify(error);
      if (serialized && serialized !== "{}") {
        return truncateErrorMessage(serialized);
      }
    } catch {
      // no-op
    }
  }

  return "Unknown webhook processing failure.";
};

const getPriceIdFromSubscription = (subscription: Stripe.Subscription) => {
  const firstItem = subscription.items.data[0];
  const priceId = firstItem?.price?.id;
  return typeof priceId === "string" ? priceId : null;
};

const getSubscriptionPeriod = (subscription: Stripe.Subscription) => {
  const firstItem = subscription.items.data[0];
  return {
    currentPeriodStart: toIsoFromUnix(firstItem?.current_period_start),
    currentPeriodEnd: toIsoFromUnix(firstItem?.current_period_end),
  };
};

const getInvoiceSubscriptionId = (invoice: Stripe.Invoice) => {
  const fromParent = getStripeObjectId(
    invoice.parent?.subscription_details?.subscription
  );

  if (fromParent) {
    return fromParent;
  }

  return getStripeObjectId((invoice as { subscription?: unknown }).subscription);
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

const getPlanIdByStripePriceId = async (stripePriceId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("subscription_plans")
    .select("id")
    .eq("stripe_price_id", stripePriceId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data && typeof data.id === "string" ? data.id : null;
};

const getPlanDetailsById = async (planId: string): Promise<PlanDetails | null> => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("subscription_plans")
    .select("id, display_name, price_cents, currency")
    .eq("id", planId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data || typeof data.id !== "string") {
    return null;
  }

  return {
    id: data.id,
    displayName: typeof data.display_name === "string" ? data.display_name : null,
    priceCents: typeof data.price_cents === "number" ? data.price_cents : null,
    currency: typeof data.currency === "string" ? data.currency : null,
  };
};

const getCreditPackDetailsById = async (
  packId: string
): Promise<CreditPackDetails | null> => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("credit_packs_store")
    .select("id, name, price_cents, currency")
    .eq("id", packId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data || typeof data.id !== "string") {
    return null;
  }

  return {
    id: data.id,
    name: typeof data.name === "string" ? data.name : null,
    priceCents: typeof data.price_cents === "number" ? data.price_cents : null,
    currency: typeof data.currency === "string" ? data.currency : null,
  };
};

const getUserEmailById = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const { data, error } = await adminClient.auth.admin.getUserById(userId);

  if (error) {
    throw error;
  }

  return typeof data.user?.email === "string" ? data.user.email : null;
};

const upsertBillingInvoiceFromStripe = async (
  invoice: Stripe.Invoice,
  userId: string
) => {
  const adminClient = getSupabaseAdminClient();
  const period = getInvoicePeriod(invoice);
  const subscriptionId = getInvoiceSubscriptionId(invoice);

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
  const hostedInvoiceUrl = getStringValue(invoice.hosted_invoice_url);
  const invoicePdfUrl = getStringValue(invoice.invoice_pdf);

  const { error } = await adminClient.from("billing_invoices").upsert(
    {
      user_id: userId,
      provider_invoice_id: invoice.id,
      provider_subscription_id: subscriptionId,
      amount_due_cents: amountDueCents,
      amount_paid_cents: amountPaidCents,
      currency,
      status,
      period_start: period.periodStart,
      period_end: period.periodEnd,
      hosted_invoice_url: hostedInvoiceUrl,
      invoice_pdf_url: invoicePdfUrl,
      ...(createdAt ? { created_at: createdAt } : {}),
    },
    { onConflict: "provider_invoice_id" }
  );

  if (error) {
    throw error;
  }
};

const getManageSubscriptionUrl = () => {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
    /\/$/,
    ""
  );
  return `${appUrl}/chat`;
};

const getUserAndPlanByStripeSubscriptionId = async (stripeSubscriptionId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("user_subscriptions")
    .select("user_id, plan_id")
    .eq("stripe_subscription_id", stripeSubscriptionId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data) {
    return { userId: null, planId: null };
  }

  return {
    userId: typeof data.user_id === "string" ? data.user_id : null,
    planId: typeof data.plan_id === "string" ? data.plan_id : null,
  };
};

const claimStripeWebhookEvent = async (
  event: Stripe.Event
): Promise<StripeWebhookClaimResult> => {
  const adminClient = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { error: insertError } = await adminClient
    .from("stripe_webhook_events")
    .insert({
      event_id: event.id,
      event_type: event.type,
      status: "processing",
      attempt_count: 1,
      updated_at: nowIso,
      last_error: null,
      processed_at: null,
    });

  if (!insertError) {
    return "claimed";
  }

  if (insertError.code !== "23505") {
    throw insertError;
  }

  const { data: existingRow, error: existingError } = await adminClient
    .from("stripe_webhook_events")
    .select("event_id, status, attempt_count, updated_at")
    .eq("event_id", event.id)
    .maybeSingle();

  if (existingError) {
    throw existingError;
  }

  if (!existingRow) {
    throw new Error("Stripe webhook idempotency row not found after conflict.");
  }

  const existing = existingRow as WebhookEventRow;
  if (existing.status === "processed") {
    return "already_processed";
  }

  const parsedUpdatedAt = existing.updated_at ? Date.parse(existing.updated_at) : Number.NaN;
  const isStaleProcessing =
    existing.status === "processing" &&
    Number.isFinite(parsedUpdatedAt) &&
    Date.now() - parsedUpdatedAt >= STRIPE_WEBHOOK_PROCESSING_STALE_MS;

  if (existing.status === "failed" || isStaleProcessing) {
    const nextAttemptCount =
      typeof existing.attempt_count === "number" && existing.attempt_count > 0
        ? existing.attempt_count + 1
        : 1;

    const { data: reacquireRows, error: reacquireError } = await adminClient
      .from("stripe_webhook_events")
      .update({
        status: "processing",
        event_type: event.type,
        attempt_count: nextAttemptCount,
        updated_at: nowIso,
        last_error: null,
      })
      .eq("event_id", event.id)
      .eq("status", existing.status)
      .eq("updated_at", existing.updated_at)
      .select("event_id")
      .limit(1);

    if (reacquireError) {
      throw reacquireError;
    }

    if (Array.isArray(reacquireRows) && reacquireRows.length > 0) {
      return "claimed";
    }
  }

  return "in_progress";
};

const markStripeWebhookEventProcessed = async (event: Stripe.Event) => {
  const adminClient = getSupabaseAdminClient();

  const { error } = await adminClient
    .from("stripe_webhook_events")
    .update({
      status: "processed",
      event_type: event.type,
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_error: null,
    })
    .eq("event_id", event.id);

  if (error) {
    throw error;
  }
};

const markStripeWebhookEventFailed = async (event: Stripe.Event, error: unknown) => {
  const adminClient = getSupabaseAdminClient();

  const { error: updateError } = await adminClient
    .from("stripe_webhook_events")
    .update({
      status: "failed",
      event_type: event.type,
      updated_at: new Date().toISOString(),
      last_error: getWebhookErrorMessage(error),
    })
    .eq("event_id", event.id);

  if (updateError) {
    throw updateError;
  }
};

const upsertUserSubscription = async ({
  userId,
  planId,
  status,
  stripeCustomerId,
  stripeSubscriptionId,
  currentPeriodStart,
  currentPeriodEnd,
}: UpsertSubscriptionInput) => {
  const adminClient = getSupabaseAdminClient();
  const payload = {
    user_id: userId,
    plan_id: planId,
    status,
    stripe_customer_id: stripeCustomerId,
    stripe_subscription_id: stripeSubscriptionId,
    current_period_start: currentPeriodStart,
    current_period_end: currentPeriodEnd,
  };

  const { data: updatedRows, error: updateError } = await adminClient
    .from("user_subscriptions")
    .update(payload)
    .eq("user_id", userId)
    .select("user_id")
    .limit(1);

  if (updateError) {
    throw updateError;
  }

  if (Array.isArray(updatedRows) && updatedRows.length > 0) {
    return;
  }

  const { error: insertError } = await adminClient
    .from("user_subscriptions")
    .insert(payload);

  if (insertError) {
    throw insertError;
  }
};

const updateSubscriptionToCanceled = async (
  stripeSubscriptionId: string,
  currentPeriodEnd: string | null
) => {
  const adminClient = getSupabaseAdminClient();

  const { error } = await adminClient
    .from("user_subscriptions")
    .update({
      status: "canceled",
      current_period_end: currentPeriodEnd,
    })
    .eq("stripe_subscription_id", stripeSubscriptionId);

  if (error) {
    throw error;
  }
};

const handleCheckoutCompleted = async (
  session: Stripe.Checkout.Session,
  stripeEventId: string
) => {
  const stripe = getStripeClient();

  if (session.mode === "payment") {
    const checkoutType = getStringValue(session.metadata?.checkout_type);
    if (checkoutType !== "credit_pack") {
      return;
    }

    let userId =
      getStringValue(session.metadata?.user_id) ??
      getStringValue(session.client_reference_id);
    let packId = getStringValue(session.metadata?.pack_id);

    if ((!userId || !packId) && session.payment_intent) {
      const paymentIntentId = getStripeObjectId(session.payment_intent);
      if (paymentIntentId) {
        const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
        userId = userId ?? getStringValue(paymentIntent.metadata?.user_id);
        packId = packId ?? getStringValue(paymentIntent.metadata?.pack_id);
      }
    }

    if (!userId || !packId) {
      throw new Error("Missing user_id or pack_id in credit pack checkout session.");
    }

    const grantResult = await grantCreditPackPurchase(userId, packId, {
      operation: "credit_grant",
      reason: "credit_pack_purchase",
      source: "stripe.webhook.checkout.session.completed",
      stripeEventId,
      stripeReference: session.id,
      metadata: {
        checkout_type: "credit_pack",
        session_id: session.id,
        pack_id: packId,
      },
      strict: true,
    });
    console.info("Credit pack granted from webhook", {
      eventId: session.id,
      userId,
      packId,
      purchaseId: grantResult.purchaseId,
      creditsGranted: grantResult.creditsGranted,
      creditsRemaining: grantResult.creditsRemaining,
    });

    const packDetails = await getCreditPackDetailsById(packId);
    const recipientEmail =
      getStringValue(session.customer_details?.email) ??
      getStringValue(session.customer_email) ??
      (await getUserEmailById(userId));

    try {
      await sendCreditPackReceiptEmail({
        toEmail: recipientEmail ?? "",
        packName: packDetails?.name ?? packId,
        creditsGranted: grantResult.creditsGranted,
        totalCredits: grantResult.creditsRemaining,
        amountCents:
          typeof session.amount_total === "number"
            ? session.amount_total
            : packDetails?.priceCents ?? null,
        currency:
          typeof session.currency === "string"
            ? session.currency
            : packDetails?.currency ?? null,
        expiresAt: grantResult.expiresAt,
        manageUrl: getManageSubscriptionUrl(),
      });
    } catch (emailError) {
      console.error("Failed to send credit pack receipt email", {
        sessionId: session.id,
        userId,
        packId,
        recipientEmail,
        error: getWebhookErrorMessage(emailError),
      });
    }
    return;
  }

  const stripeSubscriptionId = getStripeObjectId(session.subscription);
  if (!stripeSubscriptionId) {
    return;
  }

  const subscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
  const period = getSubscriptionPeriod(subscription);

  const metadataUserId = getStringValue(session.metadata?.user_id);
  const metadataPlanId = getStringValue(session.metadata?.plan_id);

  let userId = metadataUserId;
  let planId = metadataPlanId;

  if (!userId || !planId) {
    const existing = await getUserAndPlanByStripeSubscriptionId(stripeSubscriptionId);
    userId = userId ?? existing.userId;
    planId = planId ?? existing.planId;
  }

  if (!planId) {
    const priceId = getPriceIdFromSubscription(subscription);
    if (priceId) {
      planId = await getPlanIdByStripePriceId(priceId);
    }
  }

  if (!userId || !planId) {
    throw new Error("Missing user_id or plan_id in checkout.session.completed.");
  }

  await upsertUserSubscription({
    userId,
    planId,
    status: subscription.status,
    stripeCustomerId: getStripeObjectId(subscription.customer),
    stripeSubscriptionId,
    currentPeriodStart: period.currentPeriodStart,
    currentPeriodEnd: period.currentPeriodEnd,
  });

  await applyPlanMonthlyCredits(userId, planId, {
    operation: "credit_grant",
    reason: "subscription_monthly_allocation",
    source: "stripe.webhook.checkout.session.completed",
    stripeEventId,
    stripeReference: stripeSubscriptionId,
    metadata: {
      subscription_id: stripeSubscriptionId,
      session_id: session.id,
      plan_id: planId,
    },
    strict: true,
  });

  const checkoutSessionInvoiceId = getStripeObjectId(
    (session as { invoice?: unknown }).invoice
  );
  if (checkoutSessionInvoiceId) {
    try {
      const checkoutInvoice = await stripe.invoices.retrieve(checkoutSessionInvoiceId);
      await upsertBillingInvoiceFromStripe(checkoutInvoice, userId);
    } catch (invoiceSyncError) {
      console.error("Failed to sync checkout invoice", {
        sessionId: session.id,
        invoiceId: checkoutSessionInvoiceId,
        userId,
        error: getWebhookErrorMessage(invoiceSyncError),
      });
    }
  }

  const planDetails = await getPlanDetailsById(planId);
  const recipientEmail =
    getStringValue(session.customer_details?.email) ??
    getStringValue(session.customer_email) ??
    (await getUserEmailById(userId));

  try {
    await sendSubscriptionReceiptEmail({
      toEmail: recipientEmail ?? "",
      planName: planDetails?.displayName ?? planId,
      amountCents:
        typeof session.amount_total === "number"
          ? session.amount_total
          : planDetails?.priceCents ?? null,
      currency:
        typeof session.currency === "string"
          ? session.currency
          : planDetails?.currency ?? null,
      periodStart: period.currentPeriodStart,
      renewalDate: period.currentPeriodEnd,
      manageUrl: getManageSubscriptionUrl(),
    });
  } catch (emailError) {
    console.error("Failed to send subscription receipt email", {
      sessionId: session.id,
      userId,
      planId,
      recipientEmail,
      error: getWebhookErrorMessage(emailError),
    });
  }
};

const handleInvoicePaid = async (invoice: Stripe.Invoice, stripeEventId: string) => {
  const stripeSubscriptionId = getInvoiceSubscriptionId(invoice);
  if (!stripeSubscriptionId) {
    return;
  }

  const stripe = getStripeClient();
  const subscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
  const period = getSubscriptionPeriod(subscription);

  let userId = getStringValue(subscription.metadata?.user_id);
  let planId = getStringValue(subscription.metadata?.plan_id);

  if (!planId) {
    const priceId = getPriceIdFromSubscription(subscription);
    if (priceId) {
      planId = await getPlanIdByStripePriceId(priceId);
    }
  }

  if (!userId || !planId) {
    const existing = await getUserAndPlanByStripeSubscriptionId(stripeSubscriptionId);
    userId = userId ?? existing.userId;
    planId = planId ?? existing.planId;
  }

  if (!userId || !planId) {
    throw new Error("Missing user_id or plan_id in invoice.paid.");
  }

  await upsertBillingInvoiceFromStripe(invoice, userId);

  await upsertUserSubscription({
    userId,
    planId,
    status: subscription.status,
    stripeCustomerId: getStripeObjectId(subscription.customer),
    stripeSubscriptionId,
    currentPeriodStart: period.currentPeriodStart,
    currentPeriodEnd: period.currentPeriodEnd,
  });

  await applyPlanMonthlyCredits(userId, planId, {
    operation: "credit_grant",
    reason: "subscription_monthly_allocation",
    source: "stripe.webhook.invoice.paid",
    stripeEventId,
    stripeReference: invoice.id,
    metadata: {
      invoice_id: invoice.id,
      subscription_id: stripeSubscriptionId,
      plan_id: planId,
    },
    strict: true,
  });
};

const handleSubscriptionUpdated = async (subscription: Stripe.Subscription) => {
  const period = getSubscriptionPeriod(subscription);

  let userId = getStringValue(subscription.metadata?.user_id);
  let planId = getStringValue(subscription.metadata?.plan_id);

  if (!planId) {
    const priceId = getPriceIdFromSubscription(subscription);
    if (priceId) {
      planId = await getPlanIdByStripePriceId(priceId);
    }
  }

  if (!userId || !planId) {
    const existing = await getUserAndPlanByStripeSubscriptionId(subscription.id);
    userId = userId ?? existing.userId;
    planId = planId ?? existing.planId;
  }

  if (!userId || !planId) {
    throw new Error("Missing user_id or plan_id in customer.subscription.updated.");
  }

  await upsertUserSubscription({
    userId,
    planId,
    status: subscription.status,
    stripeCustomerId: getStripeObjectId(subscription.customer),
    stripeSubscriptionId: subscription.id,
    currentPeriodStart: period.currentPeriodStart,
    currentPeriodEnd: period.currentPeriodEnd,
  });
};

const handleSubscriptionDeleted = async (subscription: Stripe.Subscription) => {
  const period = getSubscriptionPeriod(subscription);
  const currentPeriodEnd = period.currentPeriodEnd;
  await updateSubscriptionToCanceled(subscription.id, currentPeriodEnd);
};

export async function POST(request: Request) {
  try {
    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "stripe.webhook",
      windowSeconds: 60,
      ipLimit: 240,
      errorMessage: "Too many webhook requests. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const stripeSignature = request.headers.get("stripe-signature");
    const webhookSecret = getStripeWebhookSecret();

    if (!stripeSignature || !webhookSecret) {
      return NextResponse.json(
        { error: "Missing Stripe webhook configuration." },
        { status: 400 }
      );
    }

    const rawBody = await request.text();
    const stripe = getStripeClient();

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(rawBody, stripeSignature, webhookSecret);
    } catch (signatureError) {
      const message =
        signatureError instanceof Error ? signatureError.message : "Invalid webhook signature.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const systemSettings = await getSystemSettings();
    if (!systemSettings.stripeEnabled) {
      void safeLogSystemEvent({
        eventType: "stripe_webhook_skipped_disabled",
        severity: "warning",
        route: "api/stripe/webhook",
        payload: {
          event_id: event.id,
          event_type: event.type,
        },
      });
      return createStripeDisabledResponse(systemSettings);
    }

    void safeLogSystemEvent({
      eventType: "stripe_webhook_received",
      severity: "info",
      route: "api/stripe/webhook",
      payload: {
        event_id: event.id,
        event_type: event.type,
        livemode: Boolean(event.livemode),
      },
    });

    const claimResult = await claimStripeWebhookEvent(event);
    if (claimResult === "already_processed") {
      return NextResponse.json({ received: true, duplicate: true });
    }

    if (claimResult === "in_progress") {
      return NextResponse.json(
        { error: "Webhook event is already being processed." },
        { status: 409 }
      );
    }

    try {
      switch (event.type) {
        case "checkout.session.completed": {
          await handleCheckoutCompleted(
            event.data.object as Stripe.Checkout.Session,
            event.id
          );
          break;
        }
        case "invoice.paid": {
          await handleInvoicePaid(event.data.object as Stripe.Invoice, event.id);
          break;
        }
        case "customer.subscription.updated": {
          await handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
          break;
        }
        case "customer.subscription.deleted": {
          await handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
          break;
        }
        default:
          break;
      }

      await markStripeWebhookEventProcessed(event);
    } catch (processingError) {
      console.error("Stripe webhook processing error", {
        eventId: event.id,
        eventType: event.type,
        error:
          processingError instanceof Error ? processingError.message : processingError,
      });
      void safeLogSystemEvent({
        eventType: "stripe_webhook_processing_error",
        severity: "error",
        route: "api/stripe/webhook",
        payload: {
          event_id: event.id,
          event_type: event.type,
          error:
            processingError instanceof Error
              ? processingError.message
              : String(processingError),
        },
      });
      try {
        await markStripeWebhookEventFailed(event, processingError);
      } catch (markFailedError) {
        console.error("Failed to persist Stripe webhook failure state", markFailedError);
      }
      throw processingError;
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook fatal error", error);
    void safeLogSystemEvent({
      eventType: "stripe_webhook_fatal_error",
      severity: "error",
      route: "api/stripe/webhook",
      payload: {
        error: error instanceof Error ? error.message : String(error),
      },
    });
    const message = error instanceof Error ? error.message : "Webhook handling failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
