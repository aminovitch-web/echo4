import { getSupabaseAdminClient } from "@/lib/server/supabase";
import { logSystemEvent } from "@/lib/server/admin";

const INPUT_TOKEN_CHAR_RATIO = 4;
const OUTPUT_TOKEN_CHAR_RATIO = 4;

const MODEL_PRICING_USD_PER_1M: Record<
  string,
  {
    input: number;
    output: number;
  }
> = {
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "gpt-4o": { input: 2.5, output: 10 },
  "gpt-4.1": { input: 5, output: 15 },
};

export type AiCostTelemetry = {
  requestTokens: number;
  responseTokens: number;
  totalTokens: number;
  requestCostUsd: number;
  responseCostUsd: number;
  totalCostUsd: number;
};

const normalizeChars = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

export const estimateTokensFromChars = (chars: number, ratio: number) =>
  chars > 0 ? Math.ceil(chars / Math.max(1, ratio)) : 0;

export const estimateModelCostUsdFromTokens = (
  model: string | null,
  inputTokens: number,
  outputTokens: number
) => {
  if (!model) {
    return 0;
  }

  const pricing = MODEL_PRICING_USD_PER_1M[model];
  if (!pricing) {
    return 0;
  }

  const inputCost = (inputTokens / 1_000_000) * pricing.input;
  const outputCost = (outputTokens / 1_000_000) * pricing.output;
  return Number((inputCost + outputCost).toFixed(6));
};

export const buildAiCostTelemetry = (input: {
  model: string | null;
  requestTokens: number;
  responseTokens: number;
}): AiCostTelemetry => {
  const requestTokens = Math.max(0, Math.floor(input.requestTokens));
  const responseTokens = Math.max(0, Math.floor(input.responseTokens));
  const totalTokens = requestTokens + responseTokens;
  const requestCostUsd = estimateModelCostUsdFromTokens(input.model, requestTokens, 0);
  const responseCostUsd = estimateModelCostUsdFromTokens(input.model, 0, responseTokens);
  const totalCostUsd = Number((requestCostUsd + responseCostUsd).toFixed(6));

  return {
    requestTokens,
    responseTokens,
    totalTokens,
    requestCostUsd,
    responseCostUsd,
    totalCostUsd,
  };
};

export const buildEstimatedAiCostTelemetryFromChars = (input: {
  model: string | null;
  inputChars: number;
  outputChars: number;
}): AiCostTelemetry => {
  const requestTokens = estimateTokensFromChars(
    normalizeChars(input.inputChars),
    INPUT_TOKEN_CHAR_RATIO
  );
  const responseTokens = estimateTokensFromChars(
    normalizeChars(input.outputChars),
    OUTPUT_TOKEN_CHAR_RATIO
  );
  return buildAiCostTelemetry({
    model: input.model,
    requestTokens,
    responseTokens,
  });
};

const isMissingRelationError = (error: unknown) => {
  if (!error || typeof error !== "object") {
    return false;
  }
  const maybe = error as {
    code?: string;
    message?: string;
    details?: string | null;
    hint?: string | null;
  };
  if (maybe.code === "42P01" || maybe.code === "PGRST205") {
    return true;
  }
  const text = [maybe.message ?? "", maybe.details ?? "", maybe.hint ?? ""]
    .join(" ")
    .toLowerCase();
  return (
    (text.includes("relation") && text.includes("does not exist")) ||
    (text.includes("could not find the table") && text.includes("schema cache"))
  );
};

const inferContextType = (route: string) => {
  const normalized = route.trim().toLowerCase();
  if (normalized.includes("/arena")) {
    return "arena" as const;
  }
  return "chat" as const;
};

export const recordAiRequestMetric = async (input: {
  userId?: string | null;
  route: string;
  model?: string | null;
  success: boolean;
  inputChars?: number | null;
  outputChars?: number | null;
  errorType?: string | null;
  errorMessage?: string | null;
}) => {
  const adminClient = getSupabaseAdminClient();

  const normalizedInputChars = normalizeChars(input.inputChars);
  const normalizedOutputChars = normalizeChars(input.outputChars);
  const estimatedTelemetry = buildEstimatedAiCostTelemetryFromChars({
    model: typeof input.model === "string" ? input.model : null,
    inputChars: normalizedInputChars,
    outputChars: normalizedOutputChars,
  });

  const { error } = await adminClient.from("ai_request_metrics").insert({
    user_id: input.userId ?? null,
    route: input.route,
    provider: "openai",
    model: input.model ?? null,
    success: input.success,
    input_chars: normalizedInputChars,
    output_chars: normalizedOutputChars,
    estimated_input_tokens: estimatedTelemetry.requestTokens,
    estimated_output_tokens: estimatedTelemetry.responseTokens,
    estimated_total_tokens: estimatedTelemetry.totalTokens,
    estimated_cost_usd: estimatedTelemetry.totalCostUsd,
    error_type: input.errorType ?? null,
    error_message: input.errorMessage ?? null,
  });

  if (error && !isMissingRelationError(error)) {
    throw error;
  }

  const { error: usageError } = await adminClient.from("ai_usage_logs").insert({
    user_id: input.userId ?? null,
    context_type: inferContextType(input.route),
    route: input.route,
    model: input.model ?? null,
    tokens_used: estimatedTelemetry.totalTokens,
    cost_estimate: estimatedTelemetry.totalCostUsd,
  });

  if (usageError && !isMissingRelationError(usageError)) {
    throw usageError;
  }
};

export const recordApiLog = async (input: {
  endpoint: string;
  responseTimeMs: number;
  statusCode: number;
  metadata?: Record<string, unknown>;
}) => {
  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient.from("api_logs").insert({
    endpoint: input.endpoint,
    response_time_ms: Math.max(0, Math.round(input.responseTimeMs)),
    status_code: Math.max(100, Math.min(599, Math.round(input.statusCode))),
    metadata: input.metadata ?? {},
  });

  if (error && !isMissingRelationError(error)) {
    throw error;
  }
};

export const touchUserLastActivity = async (userId: string | null | undefined) => {
  if (!userId || typeof userId !== "string") {
    return;
  }

  const adminClient = getSupabaseAdminClient();
  const { error } = await adminClient.rpc("touch_user_admin_last_activity", {
    p_user_id: userId,
    p_at: new Date().toISOString(),
  });

  if (error) {
    throw error;
  }
};

export const safeLogSystemEvent = async (input: {
  eventType: string;
  severity?: "info" | "warning" | "error";
  userId?: string | null;
  actorUserId?: string | null;
  route?: string | null;
  payload?: Record<string, unknown>;
}) => {
  try {
    await logSystemEvent(input);
  } catch (error) {
    console.error("Failed to write system event log", {
      eventType: input.eventType,
      route: input.route,
      error: error instanceof Error ? error.message : error,
    });
  }
};

