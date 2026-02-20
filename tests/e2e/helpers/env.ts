import path from "node:path";
import { config as loadEnv } from "dotenv";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

const readRequiredEnv = (name: string) => {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value.trim();
};

export const e2eEnv = {
  baseUrl:
    process.env.E2E_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "http://127.0.0.1:3000",
  supabaseUrl: readRequiredEnv("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: readRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceRoleKey: readRequiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
  stripeWebhookSecret: readRequiredEnv("STRIPE_WEBHOOK_SECRET"),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY?.trim() || "sk_test_e2e",
  allowMutation: process.env.E2E_ALLOW_MUTATION === "true",
};

export const mutationSkipReason =
  "E2E tests mutate real data. Set E2E_ALLOW_MUTATION=true to run this suite.";

