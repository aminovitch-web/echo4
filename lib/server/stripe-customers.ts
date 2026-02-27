import Stripe from "stripe";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const isStripeMissingCustomerError = (error: unknown) => {
  if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
    return false;
  }

  const message = (error.message ?? "").toLowerCase();
  const code = (error.code ?? "").toLowerCase();

  return code === "resource_missing" && message.includes("no such customer");
};

export const clearStripeCustomerIdForUser = async (
  userId: string,
  stripeCustomerId: string
) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient
    .from("user_subscriptions")
    .update({ stripe_customer_id: null })
    .eq("user_id", userId)
    .eq("stripe_customer_id", stripeCustomerId);

  if (error) {
    throw error;
  }
};

export const ensureStripeCustomer = async (input: {
  stripe: Stripe;
  userId: string;
  email?: string | null;
  candidateCustomerId?: string | null;
}) => {
  const { stripe, userId, email, candidateCustomerId } = input;

  if (candidateCustomerId) {
    try {
      const customer = await stripe.customers.retrieve(candidateCustomerId);
      if (!("deleted" in customer) || customer.deleted !== true) {
        return customer.id;
      }
    } catch (error) {
      if (!isStripeMissingCustomerError(error)) {
        throw error;
      }
    }

    await clearStripeCustomerIdForUser(userId, candidateCustomerId);
  }

  const customer = await stripe.customers.create({
    email: email ?? undefined,
    metadata: {
      user_id: userId,
    },
  });

  return customer.id;
};
