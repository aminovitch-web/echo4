import { getSupabaseAdminClient } from "@/lib/server/supabase";

export const FREE_TRIAL_MESSAGE_LIMIT = 10;
export const TRIAL_CHAT_MODEL = "gpt-4o-mini" as const;
export const ACTIVE_SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due"] as const;
let usersTableAvailability: "unknown" | "present" | "missing" = "unknown";

type SubscriptionPlanRelation = {
  id: string | null;
  display_name: string | null;
  monthly_credits: number | null;
  price_cents: number | null;
  currency: string | null;
  stripe_price_id: string | null;
};

type UserSubscriptionRow = {
  user_id: string | null;
  plan_id: string | null;
  status: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_plans: SubscriptionPlanRelation | SubscriptionPlanRelation[] | null;
};

export type ActivePlan = {
  userId: string;
  planId: string;
  status: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  displayName: string | null;
  monthlyCredits: number | null;
  priceCents: number | null;
  currency: string | null;
  stripePriceId: string | null;
};

export type MessageAccessDecision = {
  allowed: boolean;
  reason: "active_subscription" | "trial" | "trial_exhausted";
  activePlan: ActivePlan | null;
  trialMessagesUsed: number;
  trialMessagesRemaining: number;
  enforcedModel: typeof TRIAL_CHAT_MODEL | null;
};

const extractSubscriptionPlan = (
  relation: UserSubscriptionRow["subscription_plans"]
): SubscriptionPlanRelation | null => {
  if (!relation) {
    return null;
  }

  if (Array.isArray(relation)) {
    return relation[0] ?? null;
  }

  return relation;
};

const normalizeCount = (value: number | null) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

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

export const ensureUserBootstrap = async (userId: string, email?: string | null) => {
  const adminClient = getSupabaseAdminClient();

  if (usersTableAvailability !== "missing") {
    const { error: usersInsertError } = await adminClient
      .from("users")
      .upsert(
        {
          id: userId,
          email: typeof email === "string" ? email : null,
        },
        { onConflict: "id" }
      );

    if (usersInsertError) {
      if (isMissingRelationError(usersInsertError)) {
        usersTableAvailability = "missing";
      } else {
        usersTableAvailability = "present";
        console.warn("Failed to upsert users row", usersInsertError);
      }
    } else {
      usersTableAvailability = "present";
    }
  }

  const { data: profileRow, error: profileFetchError } = await adminClient
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (profileFetchError) {
    throw profileFetchError;
  }

  if (!profileRow) {
    const { error: profileInsertError } = await adminClient.from("profiles").insert({
      id: userId,
      credits: FREE_TRIAL_MESSAGE_LIMIT,
    });

    if (profileInsertError) {
      throw profileInsertError;
    }
  }
};

export const getUserActivePlan = async (userId: string): Promise<ActivePlan | null> => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("user_subscriptions")
    .select(
      "user_id, plan_id, status, current_period_start, current_period_end, stripe_customer_id, stripe_subscription_id, subscription_plans(id, display_name, monthly_credits, price_cents, currency, stripe_price_id)"
    )
    .eq("user_id", userId)
    .in("status", [...ACTIVE_SUBSCRIPTION_STATUSES])
    .order("current_period_end", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data || !data.plan_id || !data.user_id || !data.status) {
    return null;
  }

  const plan = extractSubscriptionPlan(
    (data as UserSubscriptionRow).subscription_plans
  );

  return {
    userId: data.user_id,
    planId: data.plan_id,
    status: data.status,
    currentPeriodStart: data.current_period_start ?? null,
    currentPeriodEnd: data.current_period_end ?? null,
    stripeCustomerId: data.stripe_customer_id ?? null,
    stripeSubscriptionId: data.stripe_subscription_id ?? null,
    displayName: plan?.display_name ?? null,
    monthlyCredits: typeof plan?.monthly_credits === "number" ? plan.monthly_credits : null,
    priceCents: typeof plan?.price_cents === "number" ? plan.price_cents : null,
    currency: typeof plan?.currency === "string" ? plan.currency : null,
    stripePriceId: typeof plan?.stripe_price_id === "string" ? plan.stripe_price_id : null,
  };
};

export const getTrialMessagesUsed = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { count, error } = await adminClient
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("role", "user");

  if (error) {
    throw error;
  }

  return normalizeCount(count ?? 0);
};

export const canUserSendMessage = async (
  userId: string
): Promise<MessageAccessDecision> => {
  const activePlan = await getUserActivePlan(userId);

  if (activePlan) {
    return {
      allowed: true,
      reason: "active_subscription",
      activePlan,
      trialMessagesUsed: 0,
      trialMessagesRemaining: 0,
      enforcedModel: null,
    };
  }

  const trialMessagesUsed = await getTrialMessagesUsed(userId);
  const trialMessagesRemaining = Math.max(FREE_TRIAL_MESSAGE_LIMIT - trialMessagesUsed, 0);

  if (trialMessagesRemaining > 0) {
    return {
      allowed: true,
      reason: "trial",
      activePlan: null,
      trialMessagesUsed,
      trialMessagesRemaining,
      enforcedModel: TRIAL_CHAT_MODEL,
    };
  }

  return {
    allowed: false,
    reason: "trial_exhausted",
    activePlan: null,
    trialMessagesUsed,
    trialMessagesRemaining,
    enforcedModel: TRIAL_CHAT_MODEL,
  };
};

export const applyPlanMonthlyCredits = async (userId: string, planId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data: planRow, error: planError } = await adminClient
    .from("subscription_plans")
    .select("monthly_credits")
    .eq("id", planId)
    .maybeSingle();

  if (planError) {
    throw planError;
  }

  const monthlyCredits =
    planRow && typeof planRow.monthly_credits === "number" ? planRow.monthly_credits : null;

  if (monthlyCredits === null) {
    return;
  }

  await ensureUserBootstrap(userId, null);

  const { error: profileUpdateError } = await adminClient
    .from("profiles")
    .update({ credits: monthlyCredits })
    .eq("id", userId);

  if (profileUpdateError) {
    throw profileUpdateError;
  }
};
