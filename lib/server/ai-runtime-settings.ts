import {
  CHAT_GENERATION_TEMPERATURE,
  CHAT_GENERATION_TOP_P,
  CHAT_MODELS,
  CHAT_SYSTEM_PROMPT_COPILOT,
  CHAT_SYSTEM_PROMPT_ENGINE,
  DEFAULT_CHAT_MODEL,
  type ChatModel,
} from "@/lib/server/chat-prompt";
import { getSupabaseAdminClient } from "@/lib/server/supabase";

type AiRuntimeSettingsRow = {
  id: string;
  temperature: number | null;
  top_p: number | null;
  max_output_tokens: number | null;
  frequency_penalty: number | null;
  presence_penalty: number | null;
  system_prompt_engine: string | null;
  system_prompt_copilot: string | null;
  enabled_models: unknown;
  default_model: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type AiRuntimeSettings = {
  temperature: number;
  topP: number;
  maxOutputTokens: number;
  frequencyPenalty: number;
  presencePenalty: number;
  systemPromptEngine: string;
  systemPromptCopilot: string;
  enabledModels: ChatModel[];
  defaultModel: ChatModel;
  createdAt: string | null;
  updatedAt: string | null;
};

export const AI_MODEL_CATALOG = [...CHAT_MODELS] as ChatModel[];

const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
const DEFAULT_FREQUENCY_PENALTY = 0;
const DEFAULT_PRESENCE_PENALTY = 0;

export const DEFAULT_AI_RUNTIME_SETTINGS: AiRuntimeSettings = {
  temperature: CHAT_GENERATION_TEMPERATURE,
  topP: CHAT_GENERATION_TOP_P,
  maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
  frequencyPenalty: DEFAULT_FREQUENCY_PENALTY,
  presencePenalty: DEFAULT_PRESENCE_PENALTY,
  systemPromptEngine: CHAT_SYSTEM_PROMPT_ENGINE,
  systemPromptCopilot: CHAT_SYSTEM_PROMPT_COPILOT,
  enabledModels: AI_MODEL_CATALOG,
  defaultModel: DEFAULT_CHAT_MODEL,
  createdAt: null,
  updatedAt: null,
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

  const errorText = [maybeError.message ?? "", maybeError.details ?? "", maybeError.hint ?? ""]
    .join(" ")
    .toLowerCase();

  return (
    (errorText.includes("relation") && errorText.includes("does not exist")) ||
    (errorText.includes("could not find the table") && errorText.includes("schema cache"))
  );
};

const asFiniteNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const normalizeModel = (value: unknown): ChatModel | null => {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return AI_MODEL_CATALOG.includes(normalized as ChatModel) ? (normalized as ChatModel) : null;
};

const sanitizeEnabledModels = (value: unknown, fallback: ChatModel[]): ChatModel[] => {
  if (!Array.isArray(value)) {
    return fallback;
  }

  const unique: ChatModel[] = [];
  for (const entry of value) {
    const model = normalizeModel(entry);
    if (!model || unique.includes(model)) {
      continue;
    }
    unique.push(model);
  }

  return unique.length > 0 ? unique : fallback;
};

const normalizeSettingsFromRow = (
  row: Partial<AiRuntimeSettingsRow> | null | undefined
): AiRuntimeSettings => {
  const fallback = DEFAULT_AI_RUNTIME_SETTINGS;
  const enabledModels = sanitizeEnabledModels(row?.enabled_models, fallback.enabledModels);
  const requestedDefault = normalizeModel(row?.default_model);
  const defaultModel = requestedDefault && enabledModels.includes(requestedDefault)
    ? requestedDefault
    : enabledModels[0] ?? fallback.defaultModel;

  const rawTemperature = asFiniteNumber(row?.temperature);
  const rawTopP = asFiniteNumber(row?.top_p);
  const rawMaxOutputTokens = asFiniteNumber(row?.max_output_tokens);
  const rawFrequencyPenalty = asFiniteNumber(row?.frequency_penalty);
  const rawPresencePenalty = asFiniteNumber(row?.presence_penalty);

  return {
    temperature:
      rawTemperature === null
        ? fallback.temperature
        : Number(clamp(rawTemperature, 0, 2).toFixed(2)),
    topP: rawTopP === null ? fallback.topP : Number(clamp(rawTopP, 0.01, 1).toFixed(2)),
    maxOutputTokens:
      rawMaxOutputTokens === null
        ? fallback.maxOutputTokens
        : clamp(Math.floor(rawMaxOutputTokens), 1, 16384),
    frequencyPenalty:
      rawFrequencyPenalty === null
        ? fallback.frequencyPenalty
        : Number(clamp(rawFrequencyPenalty, -2, 2).toFixed(2)),
    presencePenalty:
      rawPresencePenalty === null
        ? fallback.presencePenalty
        : Number(clamp(rawPresencePenalty, -2, 2).toFixed(2)),
    systemPromptEngine:
      typeof row?.system_prompt_engine === "string"
        ? row.system_prompt_engine
        : fallback.systemPromptEngine,
    systemPromptCopilot:
      typeof row?.system_prompt_copilot === "string"
        ? row.system_prompt_copilot
        : fallback.systemPromptCopilot,
    enabledModels,
    defaultModel,
    createdAt: typeof row?.created_at === "string" ? row.created_at : null,
    updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
  };
};

export const getAiRuntimeSettings = async (): Promise<AiRuntimeSettings> => {
  const adminClient = getSupabaseAdminClient();

  const { data, error } = await adminClient
    .from("ai_runtime_settings")
    .select(
      "id, temperature, top_p, max_output_tokens, frequency_penalty, presence_penalty, system_prompt_engine, system_prompt_copilot, enabled_models, default_model, created_at, updated_at"
    )
    .eq("id", "default")
    .maybeSingle();

  if (error) {
    if (isMissingRelationError(error)) {
      return DEFAULT_AI_RUNTIME_SETTINGS;
    }
    throw error;
  }

  return normalizeSettingsFromRow((data as AiRuntimeSettingsRow | null) ?? null);
};

export type UpsertAiRuntimeSettingsInput = {
  temperature: number;
  topP: number;
  maxOutputTokens: number;
  frequencyPenalty: number;
  presencePenalty: number;
  systemPromptEngine: string;
  systemPromptCopilot: string;
  enabledModels: ChatModel[];
  defaultModel: ChatModel;
};

export const upsertAiRuntimeSettings = async (
  input: UpsertAiRuntimeSettingsInput,
  updatedBy: string
) => {
  const adminClient = getSupabaseAdminClient();

  const payload = {
    id: "default",
    temperature: Number(clamp(input.temperature, 0, 2).toFixed(2)),
    top_p: Number(clamp(input.topP, 0.01, 1).toFixed(2)),
    max_output_tokens: clamp(Math.floor(input.maxOutputTokens), 1, 16384),
    frequency_penalty: Number(clamp(input.frequencyPenalty, -2, 2).toFixed(2)),
    presence_penalty: Number(clamp(input.presencePenalty, -2, 2).toFixed(2)),
    system_prompt_engine: input.systemPromptEngine,
    system_prompt_copilot: input.systemPromptCopilot,
    enabled_models: input.enabledModels,
    default_model: input.defaultModel,
    updated_by: updatedBy,
    updated_at: new Date().toISOString(),
  };

  const { error } = await adminClient
    .from("ai_runtime_settings")
    .upsert(payload, { onConflict: "id" });

  if (error) {
    if (isMissingRelationError(error)) {
      throw new Error(
        "ai_runtime_settings table is missing. Run migration 2026-02-21-ai-runtime-settings.sql."
      );
    }
    throw error;
  }

  return getAiRuntimeSettings();
};

export const intersectEnabledModels = (
  requestedModels: ChatModel[],
  enabledModels: ChatModel[]
): ChatModel[] => {
  const allowed = new Set(enabledModels);
  const unique: ChatModel[] = [];

  for (const model of requestedModels) {
    if (!allowed.has(model) || unique.includes(model)) {
      continue;
    }
    unique.push(model);
  }

  return unique;
};
