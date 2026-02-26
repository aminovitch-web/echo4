import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { e2eEnv } from "./env";

type JsonObject = Record<string, unknown>;

const sharedAuthConfig = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
};

export const adminClient = createClient(
  e2eEnv.supabaseUrl,
  e2eEnv.supabaseServiceRoleKey,
  sharedAuthConfig
);

export const anonClient = createClient(
  e2eEnv.supabaseUrl,
  e2eEnv.supabaseAnonKey,
  sharedAuthConfig
);

export type E2EUser = {
  id: string;
  email: string;
  password: string;
};

const e2eEmailDomain =
  (process.env.E2E_EMAIL_DOMAIN ?? "").trim().toLowerCase() || "gmail.com";

export const buildRandomEmail = (prefix = "e2e-user") =>
  `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@${e2eEmailDomain}`;

export const buildRandomPassword = () => `E2e!${randomUUID().replace(/-/g, "").slice(0, 16)}#`;

export const createConfirmedUser = async (input?: {
  email?: string;
  password?: string;
  metadata?: JsonObject;
}): Promise<E2EUser> => {
  const email = input?.email ?? buildRandomEmail();
  const password = input?.password ?? buildRandomPassword();
  const metadata = input?.metadata ?? {};

  const { data, error } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      ...metadata,
      e2e: true,
    },
  });

  if (error || !data.user?.id) {
    throw new Error(error?.message ?? "Failed to create confirmed E2E user.");
  }

  return {
    id: data.user.id,
    email,
    password,
  };
};

export const deleteUserById = async (userId: string) => {
  const { error } = await adminClient.auth.admin.deleteUser(userId);
  if (!error) {
    return;
  }

  const message = error.message.toLowerCase();
  const ignorable =
    message.includes("user not found") || message.includes("database error deleting user");

  if (!ignorable) {
    throw error;
  }
};

export const findUserIdByEmail = async (email: string): Promise<string | null> => {
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error) {
      throw error;
    }

    const users = data.users ?? [];
    const match = users.find(
      (candidate) =>
        typeof candidate.email === "string" &&
        candidate.email.toLowerCase() === email.toLowerCase()
    );
    if (match?.id) {
      return match.id;
    }

    if (users.length < perPage) {
      return null;
    }

    page += 1;
  }
};

export const signInWithPassword = async (email: string, password: string) => {
  const anonResult = await anonClient.auth.signInWithPassword({
    email,
    password,
  });

  if (!anonResult.error && anonResult.data.session?.access_token) {
    return {
      accessToken: anonResult.data.session.access_token,
      userId: anonResult.data.user?.id ?? null,
    };
  }

  // In hardened environments (Captcha enabled on Auth), anon password sign-in
  // can be rejected for automated E2E calls. For tests only, fall back to
  // service-role client to mint a regular user session token.
  const serviceAuthClient = createClient(
    e2eEnv.supabaseUrl,
    e2eEnv.supabaseServiceRoleKey,
    sharedAuthConfig
  );
  const serviceResult = await serviceAuthClient.auth.signInWithPassword({
    email,
    password,
  });

  if (serviceResult.error || !serviceResult.data.session?.access_token) {
    throw new Error(
      serviceResult.error?.message ??
        anonResult.error?.message ??
        "Failed to sign in test user."
    );
  }

  return {
    accessToken: serviceResult.data.session.access_token,
    userId: serviceResult.data.user?.id ?? null,
  };
};

export const ensureSuperAdminRole = async (userId: string, grantedBy?: string) => {
  await ensureAdminRole(userId, "super_admin", grantedBy);
};

export const ensureAdminRole = async (
  userId: string,
  role: "admin" | "super_admin",
  grantedBy?: string
) => {
  const { error } = await adminClient.from("user_roles").upsert(
    {
      user_id: userId,
      role,
      granted_by: grantedBy ?? userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    throw error;
  }
};

export const getAnyActivePlanId = async () => {
  const { data, error } = await adminClient
    .from("subscription_plans")
    .select("id")
    .eq("active", true)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return typeof data?.id === "string" ? data.id : null;
};

export const getAnyActiveStripePlanId = async () => {
  const { data, error } = await adminClient
    .from("subscription_plans")
    .select("id, stripe_price_id")
    .eq("active", true)
    .not("stripe_price_id", "is", null)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return typeof data?.id === "string" ? data.id : null;
};

export const getAnyActiveCreditPackId = async () => {
  const { data, error } = await adminClient
    .from("credit_packs_store")
    .select("id")
    .eq("active", true)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return typeof data?.id === "string" ? data.id : null;
};

export const upsertProfileCredits = async (userId: string, credits: number) => {
  const normalized = Math.max(0, Math.floor(credits));
  const { error } = await adminClient.from("profiles").upsert(
    {
      id: userId,
      credits: normalized,
    },
    { onConflict: "id" }
  );

  if (error) {
    throw error;
  }
};

export const getTotalCredits = async (userId: string) => {
  const [{ data: profileData, error: profileError }, { data: purchasesData, error: purchasesError }] =
    await Promise.all([
      adminClient.from("profiles").select("credits").eq("id", userId).maybeSingle(),
      adminClient
        .from("user_credit_purchases")
        .select("credits_remaining, expires_at")
        .eq("user_id", userId)
        .gt("credits_remaining", 0),
    ]);

  if (profileError) {
    throw profileError;
  }
  if (purchasesError) {
    throw purchasesError;
  }

  const profileCredits =
    profileData && typeof profileData.credits === "number"
      ? Math.max(0, Math.floor(profileData.credits))
      : 0;

  const nowMs = Date.now();
  const purchaseCredits = ((purchasesData as Array<{
    credits_remaining: number | null;
    expires_at: string | null;
  }> | null) ?? []).reduce((sum, row) => {
    const remaining =
      typeof row.credits_remaining === "number"
        ? Math.max(0, Math.floor(row.credits_remaining))
        : 0;

    if (remaining === 0) {
      return sum;
    }

    const expiresAtMs = row.expires_at ? Date.parse(row.expires_at) : Number.NaN;
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
      return sum;
    }

    return sum + remaining;
  }, 0);

  return profileCredits + purchaseCredits;
};

export const getLatestLedgerEntry = async (userId: string) => {
  const { data, error } = await adminClient
    .from("credit_ledger")
    .select(
      "id, operation, reason, source, credits_delta, balance_before, balance_after, created_at"
    )
    .eq("user_id", userId)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
};

export const getWebhookEventStatus = async (eventId: string) => {
  const { data, error } = await adminClient
    .from("stripe_webhook_events")
    .select("status")
    .eq("event_id", eventId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return typeof data?.status === "string" ? data.status : null;
};

export const countAdminActions = async (targetUserId: string, actionTypes: string[]) => {
  const { count, error } = await adminClient
    .from("admin_action_logs")
    .select("id", { count: "exact", head: true })
    .eq("target_user_id", targetUserId)
    .in("action_type", actionTypes);

  if (error) {
    throw error;
  }

  return count ?? 0;
};

export const setStripeProcessingEnabled = async (enabled: boolean) => {
  const { error } = await adminClient.from("system_settings").upsert(
    {
      id: "default",
      stripe_enabled: enabled,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  if (error) {
    throw error;
  }
};

export const getSystemSettings = async () => {
  const { data, error } = await adminClient
    .from("system_settings")
    .select("ai_requests_enabled, stripe_enabled, maintenance_mode")
    .eq("id", "default")
    .maybeSingle();

  if (error) {
    throw error;
  }

  return {
    aiRequestsEnabled: data?.ai_requests_enabled !== false,
    stripeEnabled: data?.stripe_enabled !== false,
    maintenanceMode: data?.maintenance_mode === true,
  };
};
