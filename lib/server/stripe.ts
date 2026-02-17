import Stripe from "stripe";

let cachedStripeClient: Stripe | null = null;

export const getStripeSecretKey = () => process.env.STRIPE_SECRET_KEY ?? null;

export const getStripeWebhookSecret = () => process.env.STRIPE_WEBHOOK_SECRET ?? null;

export const getStripeClient = () => {
  const secretKey = getStripeSecretKey();

  if (!secretKey) {
    throw new Error("Missing STRIPE_SECRET_KEY.");
  }

  if (!cachedStripeClient) {
    cachedStripeClient = new Stripe(secretKey);
  }

  return cachedStripeClient;
};
