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

const normalizeChars = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

const estimateTokens = (chars: number, ratio: number) =>
  chars > 0 ? Math.ceil(chars / Math.max(1, ratio)) : 0;

const estimateCostUsd = (model: string | null, inputTokens: number, outputTokens: number) => {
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
  const estimatedInputTokens = estimateTokens(normalizedInputChars, INPUT_TOKEN_CHAR_RATIO);
  const estimatedOutputTokens = estimateTokens(normalizedOutputChars, OUTPUT_TOKEN_CHAR_RATIO);
  const estimatedTotalTokens = estimatedInputTokens + estimatedOutputTokens;
  const estimatedCostUsd = estimateCostUsd(
    typeof input.model === "string" ? input.model : null,
    estimatedInputTokens,
    estimatedOutputTokens
  );

  const { error } = await adminClient.from("ai_request_metrics").insert({
    user_id: input.userId ?? null,
    route: input.route,
    provider: "openai",
    model: input.model ?? null,
    success: input.success,
    input_chars: normalizedInputChars,
    output_chars: normalizedOutputChars,
    estimated_input_tokens: estimatedInputTokens,
    estimated_output_tokens: estimatedOutputTokens,
    estimated_total_tokens: estimatedTotalTokens,
    estimated_cost_usd: estimatedCostUsd,
    error_type: input.errorType ?? null,
    error_message: input.errorMessage ?? null,
  });

  if (error) {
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

