#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const ROOT_DIR = process.cwd();
const ENV_FILE = path.join(ROOT_DIR, ".env.local");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function normalizeCurrency(value) {
  if (typeof value !== "string" || !value.trim()) {
    return "eur";
  }

  return value.trim().toLowerCase();
}

async function getOrCreateProduct(stripe, plan) {
  const existingProducts = await stripe.products.list({ active: true, limit: 100 });
  const found = existingProducts.data.find(
    (product) => product.metadata && product.metadata.echo4_plan_id === plan.id
  );

  if (found) {
    return found;
  }

  return stripe.products.create({
    name: plan.display_name || plan.id,
    metadata: {
      echo4_plan_id: plan.id,
      source: "echo4",
    },
  });
}

async function getOrCreateRecurringMonthlyPrice(stripe, productId, plan) {
  const currency = normalizeCurrency(plan.currency);
  const targetAmount = plan.price_cents;
  if (typeof targetAmount !== "number" || targetAmount <= 0) {
    throw new Error(`Plan ${plan.id} has invalid price_cents=${String(plan.price_cents)}`);
  }

  const prices = await stripe.prices.list({
    product: productId,
    active: true,
    limit: 100,
  });

  const match = prices.data.find(
    (price) =>
      price.type === "recurring" &&
      price.recurring &&
      price.recurring.interval === "month" &&
      price.currency === currency &&
      price.unit_amount === targetAmount
  );

  if (match) {
    return match;
  }

  return stripe.prices.create({
    product: productId,
    currency,
    unit_amount: targetAmount,
    recurring: {
      interval: "month",
    },
    metadata: {
      echo4_plan_id: plan.id,
      source: "echo4",
    },
    nickname: `${plan.display_name || plan.id} Monthly`,
  });
}

async function isValidStripePriceId(stripe, priceId) {
  if (typeof priceId !== "string" || !priceId.trim()) {
    return false;
  }

  try {
    const price = await stripe.prices.retrieve(priceId.trim());
    return Boolean(price && price.id);
  } catch {
    return false;
  }
}

async function main() {
  loadEnvFile(ENV_FILE);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment."
    );
  }

  if (!stripeSecretKey) {
    throw new Error("Missing STRIPE_SECRET_KEY in environment.");
  }

  const stripe = new Stripe(stripeSecretKey);
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

  const { data: plans, error: plansError } = await supabase
    .from("subscription_plans")
    .select("id, display_name, price_cents, currency, stripe_price_id, active")
    .eq("active", true)
    .order("price_cents", { ascending: true });

  if (plansError) {
    throw new Error(`Failed to load plans: ${plansError.message}`);
  }

  const rows = plans || [];
  if (rows.length === 0) {
    console.log("No active subscription plans found.");
    return;
  }

  console.log(`Found ${rows.length} active plans. Syncing Stripe prices...`);
  const updated = [];

  for (const plan of rows) {
    const existingPriceId =
      typeof plan.stripe_price_id === "string" ? plan.stripe_price_id : null;
    const existingIsValid = await isValidStripePriceId(stripe, existingPriceId);

    let finalPriceId = existingPriceId;

    if (!existingIsValid) {
      const product = await getOrCreateProduct(stripe, plan);
      const price = await getOrCreateRecurringMonthlyPrice(stripe, product.id, plan);
      finalPriceId = price.id;
    }

    if (!finalPriceId) {
      throw new Error(`Could not resolve Stripe price for plan ${plan.id}.`);
    }

    if (existingPriceId !== finalPriceId) {
      const { error: updateError } = await supabase
        .from("subscription_plans")
        .update({ stripe_price_id: finalPriceId })
        .eq("id", plan.id);

      if (updateError) {
        throw new Error(
          `Failed to update stripe_price_id for plan ${plan.id}: ${updateError.message}`
        );
      }
    }

    updated.push({
      id: plan.id,
      stripe_price_id: finalPriceId,
      changed: existingPriceId !== finalPriceId,
    });
  }

  console.log("Sync complete:");
  for (const row of updated) {
    console.log(`- ${row.id}: ${row.stripe_price_id}${row.changed ? " (updated)" : " (kept)"}`);
  }
}

main().catch((error) => {
  console.error("[sync-subscription-prices] ERROR:", error.message);
  process.exit(1);
});

