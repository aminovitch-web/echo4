import { getSupabaseAdminClient } from "@/lib/server/supabase";
import type { ChatModel } from "@/lib/server/chat-prompt";

export const FREE_TRIAL_MESSAGE_LIMIT = 10;
export const TRIAL_CHAT_MODEL = "gpt-4o-mini" as const;
export const ACTIVE_SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due"] as const;
let usersTableAvailability: "unknown" | "present" | "missing" = "unknown";
const ALL_PREMIUM_CHAT_MODELS: ChatModel[] = ["gpt-4o-mini", "gpt-4o", "gpt-4.1"];
const PACK_ONLY_ALLOW_GPT4O = process.env.CREDIT_PACK_ALLOW_GPT4O === "true";
const PACK_ONLY_ALLOWED_CHAT_MODELS: ChatModel[] = PACK_ONLY_ALLOW_GPT4O
  ? ["gpt-4o-mini", "gpt-4o"]
  : ["gpt-4o-mini"];
const PLAN_ALLOWED_CHAT_MODELS: Record<string, ChatModel[]> = {
  discovery: ["gpt-4o-mini"],
  regular: ALL_PREMIUM_CHAT_MODELS,
  power: ALL_PREMIUM_CHAT_MODELS,
  pro_plus: ALL_PREMIUM_CHAT_MODELS,
};

type ConsumeCreditsRpcRow = {
  allowed: boolean | null;
  credits_remaining: number | null;
};

type CreditPackPurchaseRow = {
  id: string;
  credits_remaining: number | null;
  expires_at: string | null;
  created_at: string | null;
};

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
  reason:
    | "active_subscription"
    | "subscription_credits_exhausted"
    | "trial"
    | "trial_exhausted"
    | "credit_pack";
  activePlan: ActivePlan | null;
  trialMessagesUsed: number;
  trialMessagesRemaining: number;
  creditsRemaining: number | null;
  enforcedModel: ChatModel | null;
  allowedModels: ChatModel[];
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

const normalizeNonNegativeCount = (value: number | null) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

const getPlanAllowedModels = (planId: string | null | undefined): ChatModel[] => {
  if (typeof planId !== "string" || planId.trim().length === 0) {
    return ["gpt-4o-mini"];
  }

  const normalizedPlanId = planId.trim().toLowerCase();
  return PLAN_ALLOWED_CHAT_MODELS[normalizedPlanId] ?? ["gpt-4o-mini"];
};

const toEnforcedModel = (allowedModels: ChatModel[]): ChatModel | null => {
  if (allowedModels.length === 1) {
    return allowedModels[0];
  }

  return null;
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

const getUserCredits = async (userId: string) => {
  const adminClient = getSupabaseAdminClient();
  const [{ data: profileData, error: profileError }, { data: purchaseRows, error: purchasesError }] =
    await Promise.all([
      adminClient
        .from("profiles")
        .select("credits")
        .eq("id", userId)
        .maybeSingle(),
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
    if (isMissingRelationError(purchasesError)) {
      const profileCredits =
        profileData && typeof profileData.credits === "number" ? profileData.credits : null;
      return normalizeNonNegativeCount(profileCredits);
    }
    throw purchasesError;
  }

  const profileCredits =
    profileData && typeof profileData.credits === "number" ? profileData.credits : null;
  const nowMs = Date.now();
  const purchasedCredits = ((purchaseRows as CreditPackPurchaseRow[] | null) ?? []).reduce(
    (sum, row) => {
      const remaining = normalizeNonNegativeCount(row.credits_remaining ?? null);
      if (remaining <= 0) {
        return sum;
      }

      const expiresAtMs =
        typeof row.expires_at === "string" ? Date.parse(row.expires_at) : Number.NaN;
      if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
        return sum;
      }

      return sum + remaining;
    },
    0
  );

  return normalizeNonNegativeCount(profileCredits) + purchasedCredits;
};

const consumeProfileCreditsOnly = async (userId: string, amount = 1): Promise<number | null> => {
  const adminClient = getSupabaseAdminClient();
  const MAX_RETRIES = 5;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const { data: profileRow, error: profileError } = await adminClient
      .from("profiles")
      .select("credits")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    const currentCredits = normalizeNonNegativeCount(
      profileRow && typeof profileRow.credits === "number" ? profileRow.credits : null
    );

    if (currentCredits < amount) {
      return null;
    }

    const nextCredits = currentCredits - amount;
    const { data: updatedRows, error: updateError } = await adminClient
      .from("profiles")
      .update({ credits: nextCredits })
      .eq("id", userId)
      .eq("credits", currentCredits)
      .select("credits")
      .limit(1);

    if (updateError) {
      throw updateError;
    }

    const updatedRow = Array.isArray(updatedRows) ? updatedRows[0] : null;
    if (updatedRow && typeof updatedRow.credits === "number") {
      return normalizeNonNegativeCount(updatedRow.credits);
    }
  }

  throw new Error("Failed to consume profile credits due to concurrent updates.");
};

export const consumeSubscriptionCredit = async (
  userId: string,
  amount = 1
): Promise<number | null> => {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("Credit amount must be a positive integer.");
  }

  await ensureUserBootstrap(userId, null);
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient.rpc("consume_user_credits_fifo", {
    p_user_id: userId,
    p_amount: amount,
  });

  if (error) {
    if (isMissingRelationError(error)) {
      return consumeProfileCreditsOnly(userId, amount);
    }
    const message = (error.message ?? "").toLowerCase();
    if (message.includes("function") && message.includes("does not exist")) {
      return consumeProfileCreditsOnly(userId, amount);
    }
    throw error;
  }

  const row = Array.isArray(data)
    ? ((data[0] as ConsumeCreditsRpcRow | undefined) ?? null)
    : ((data as ConsumeCreditsRpcRow | null) ?? null);

  if (!row || row.allowed !== true) {
    return null;
  }

  return normalizeNonNegativeCount(row.credits_remaining);
};

const getPackOnlyAllowedModels = (): ChatModel[] => PACK_ONLY_ALLOWED_CHAT_MODELS;

const normalizeAllowedModels = (models: ChatModel[]): ChatModel[] => {
  const unique = [...new Set(models)] as ChatModel[];
  return unique.length > 0 ? unique : (["gpt-4o-mini"] as ChatModel[]);
};

export const isModelAllowedForAccess = (
  selectedModel: ChatModel,
  accessDecision: Pick<MessageAccessDecision, "allowedModels">
) => normalizeAllowedModels(accessDecision.allowedModels).includes(selectedModel);

const getAllowedModelsForAccess = (
  activePlan: ActivePlan | null,
  reason: MessageAccessDecision["reason"]
): ChatModel[] => {
  if (activePlan) {
    return normalizeAllowedModels(getPlanAllowedModels(activePlan.planId));
  }

  if (reason === "credit_pack") {
    return normalizeAllowedModels(getPackOnlyAllowedModels());
  }

  return ["gpt-4o-mini"];
};

const getEnforcedModelForAccess = (
  activePlan: ActivePlan | null,
  reason: MessageAccessDecision["reason"]
) => toEnforcedModel(getAllowedModelsForAccess(activePlan, reason));

export const canUserSendMessage = async (
  userId: string
): Promise<MessageAccessDecision> => {
  const activePlan = await getUserActivePlan(userId);
  const totalCredits = await getUserCredits(userId);

  if (activePlan) {
    const allowedModels = getAllowedModelsForAccess(activePlan, "active_subscription");
    const enforcedModel = toEnforcedModel(allowedModels);

    if (totalCredits > 0) {
      return {
        allowed: true,
        reason: "active_subscription",
        activePlan,
        trialMessagesUsed: 0,
        trialMessagesRemaining: 0,
        creditsRemaining: totalCredits,
        enforcedModel,
        allowedModels,
      };
    }

    return {
      allowed: false,
      reason: "subscription_credits_exhausted",
      activePlan,
      trialMessagesUsed: 0,
      trialMessagesRemaining: 0,
      creditsRemaining: totalCredits,
      enforcedModel,
      allowedModels,
    };
  }

  const trialMessagesUsedByUserMessages = await getTrialMessagesUsed(userId);
  const trialMessagesRemainingByUserMessages = Math.max(
    FREE_TRIAL_MESSAGE_LIMIT - trialMessagesUsedByUserMessages,
    0
  );
  const trialCreditsRemaining = Math.min(totalCredits, FREE_TRIAL_MESSAGE_LIMIT);
  const trialMessagesRemaining = Math.min(
    trialMessagesRemainingByUserMessages,
    trialCreditsRemaining
  );
  const trialMessagesUsed = Math.max(
    FREE_TRIAL_MESSAGE_LIMIT - trialMessagesRemaining,
    0
  );

  if (trialMessagesRemaining > 0) {
    const allowedModels = getAllowedModelsForAccess(null, "trial");
    return {
      allowed: true,
      reason: "trial",
      activePlan: null,
      trialMessagesUsed,
      trialMessagesRemaining,
      creditsRemaining: totalCredits,
      enforcedModel: getEnforcedModelForAccess(null, "trial"),
      allowedModels,
    };
  }

  if (totalCredits > 0) {
    const allowedModels = getAllowedModelsForAccess(null, "credit_pack");
    return {
      allowed: true,
      reason: "credit_pack",
      activePlan: null,
      trialMessagesUsed,
      trialMessagesRemaining,
      creditsRemaining: totalCredits,
      enforcedModel: getEnforcedModelForAccess(null, "credit_pack"),
      allowedModels,
    };
  }

  const allowedModels = getAllowedModelsForAccess(null, "trial_exhausted");
  return {
    allowed: false,
    reason: "trial_exhausted",
    activePlan: null,
    trialMessagesUsed,
    trialMessagesRemaining,
    creditsRemaining: totalCredits,
    enforcedModel: getEnforcedModelForAccess(null, "trial_exhausted"),
    allowedModels,
  };
};

type CreditPackPurchaseGrantRow = {
  purchase_id: string | null;
  credits_granted: number | null;
  credits_remaining: number | null;
  expires_at: string | null;
  total_credits: number | null;
};

type CreditPackStoreGrantRow = {
  id: string;
  credits: number | null;
  expires_after_days: number | null;
  active?: boolean | null;
};

const isMissingRpcFunctionError = (error: unknown, functionName: string) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeError = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };

  if (maybeError.code === "42883" || maybeError.code === "PGRST202") {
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
    errorText.includes("function") &&
    errorText.includes(functionName.toLowerCase()) &&
    errorText.includes("does not exist")
  );
};

const grantCreditPackPurchaseDirect = async (userId: string, packId: string) => {
  const adminClient = getSupabaseAdminClient();

  const { data: packRowRaw, error: packError } = await adminClient
    .from("credit_packs_store")
    .select("id, credits, expires_after_days, active")
    .eq("id", packId)
    .eq("active", true)
    .maybeSingle();

  if (packError) {
    throw packError;
  }

  const packRow = (packRowRaw as CreditPackStoreGrantRow | null) ?? null;
  if (!packRow || typeof packRow.id !== "string") {
    throw new Error("Credit pack not found or inactive.");
  }

  const creditsGranted = normalizeNonNegativeCount(packRow.credits);
  if (creditsGranted <= 0) {
    throw new Error("Credit pack credits must be > 0.");
  }

  const expiresAfterDays = normalizeNonNegativeCount(packRow.expires_after_days);
  if (expiresAfterDays <= 0) {
    throw new Error("Credit pack expires_after_days must be > 0.");
  }

  const expiresAtDate = new Date(Date.now() + expiresAfterDays * 24 * 60 * 60 * 1000);
  const expiresAt = expiresAtDate.toISOString();

  const { data: insertedRows, error: insertError } = await adminClient
    .from("user_credit_purchases")
    .insert({
      user_id: userId,
      pack_id: packId,
      credits_granted: creditsGranted,
      credits_remaining: creditsGranted,
      expires_at: expiresAt,
    })
    .select("id")
    .limit(1);

  if (insertError) {
    throw insertError;
  }

  const insertedRow = Array.isArray(insertedRows)
    ? ((insertedRows[0] as { id?: unknown } | undefined) ?? null)
    : null;

  const purchaseId = insertedRow && typeof insertedRow.id === "string" ? insertedRow.id : null;

  const [{ data: profileRow, error: profileError }, { data: purchases, error: purchasesError }] =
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
    profileRow && typeof profileRow.credits === "number" ? profileRow.credits : null;
  const nowMs = Date.now();
  const purchasedCredits = (
    (purchases as Array<{ credits_remaining: number | null; expires_at: string | null }> | null) ??
    []
  ).reduce((sum, row) => {
    const remaining = normalizeNonNegativeCount(row.credits_remaining);
    if (remaining <= 0) {
      return sum;
    }

    const expiresAtMs = typeof row.expires_at === "string" ? Date.parse(row.expires_at) : Number.NaN;
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
      return sum;
    }

    return sum + remaining;
  }, 0);

  return {
    purchaseId,
    creditsGranted,
    creditsRemaining: normalizeNonNegativeCount(profileCredits) + purchasedCredits,
    expiresAt,
  };
};

export const grantCreditPackPurchase = async (userId: string, packId: string) => {
  await ensureUserBootstrap(userId, null);
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient.rpc("grant_credit_pack_purchase", {
    p_user_id: userId,
    p_pack_id: packId,
  });

  if (error) {
    if (isMissingRpcFunctionError(error, "grant_credit_pack_purchase")) {
      return grantCreditPackPurchaseDirect(userId, packId);
    }
    throw error;
  }

  const row = Array.isArray(data)
    ? ((data[0] as CreditPackPurchaseGrantRow | undefined) ?? null)
    : ((data as CreditPackPurchaseGrantRow | null) ?? null);

  if (!row) {
    throw new Error("Failed to grant credit pack purchase.");
  }

  return {
    purchaseId: typeof row.purchase_id === "string" ? row.purchase_id : null,
    creditsGranted: normalizeNonNegativeCount(row.credits_granted),
    creditsRemaining: normalizeNonNegativeCount(row.total_credits),
    expiresAt: typeof row.expires_at === "string" ? row.expires_at : null,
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
