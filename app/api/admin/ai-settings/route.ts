import { NextResponse } from "next/server";
import {
  AI_MODEL_CATALOG,
  DEFAULT_AI_RUNTIME_SETTINGS,
  getAiRuntimeSettings,
  upsertAiRuntimeSettings,
  type UpsertAiRuntimeSettingsInput,
} from "@/lib/server/ai-runtime-settings";
import { enforceApiRateLimit } from "@/lib/server/api-rate-limit";
import {
  logAdminAction,
  requireAdminFromSessionCookie,
} from "@/lib/server/admin";
import type { ChatModel } from "@/lib/server/chat-prompt";

export const runtime = "nodejs";

type RequestBody = {
  temperature?: unknown;
  top_p?: unknown;
  max_output_tokens?: unknown;
  frequency_penalty?: unknown;
  presence_penalty?: unknown;
  system_prompt_engine?: unknown;
  system_prompt_copilot?: unknown;
  enabled_models?: unknown;
  default_model?: unknown;
};

const toFiniteNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const toModel = (value: unknown): ChatModel | null => {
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
    const model = toModel(entry);
    if (!model || unique.includes(model)) {
      continue;
    }
    unique.push(model);
  }

  return unique.length > 0 ? unique : fallback;
};

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request, { requireSuperAdmin: true });
    if (!guard.ok) {
      return guard.response;
    }

    const settings = await getAiRuntimeSettings();
    return NextResponse.json({
      settings: {
        temperature: settings.temperature,
        top_p: settings.topP,
        max_output_tokens: settings.maxOutputTokens,
        frequency_penalty: settings.frequencyPenalty,
        presence_penalty: settings.presencePenalty,
        system_prompt_engine: settings.systemPromptEngine,
        system_prompt_copilot: settings.systemPromptCopilot,
        enabled_models: settings.enabledModels,
        default_model: settings.defaultModel,
        updated_at: settings.updatedAt,
      },
      defaults: {
        temperature: DEFAULT_AI_RUNTIME_SETTINGS.temperature,
        top_p: DEFAULT_AI_RUNTIME_SETTINGS.topP,
        max_output_tokens: DEFAULT_AI_RUNTIME_SETTINGS.maxOutputTokens,
        frequency_penalty: DEFAULT_AI_RUNTIME_SETTINGS.frequencyPenalty,
        presence_penalty: DEFAULT_AI_RUNTIME_SETTINGS.presencePenalty,
        system_prompt_engine: DEFAULT_AI_RUNTIME_SETTINGS.systemPromptEngine,
        system_prompt_copilot: DEFAULT_AI_RUNTIME_SETTINGS.systemPromptCopilot,
        enabled_models: DEFAULT_AI_RUNTIME_SETTINGS.enabledModels,
        default_model: DEFAULT_AI_RUNTIME_SETTINGS.defaultModel,
      },
      model_catalog: AI_MODEL_CATALOG,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load AI runtime settings.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const guard = await requireAdminFromSessionCookie(request, { requireSuperAdmin: true });
    if (!guard.ok) {
      return guard.response;
    }

    const rateLimitResponse = await enforceApiRateLimit({
      request,
      scope: "admin.ai_settings.update",
      userId: guard.userId,
      userLimit: 12,
      ipLimit: 40,
      windowSeconds: 60,
      errorMessage: "Too many AI settings updates. Try again shortly.",
    });
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    let body: RequestBody;
    try {
      body = (await request.json()) as RequestBody;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const current = await getAiRuntimeSettings();
    const enabledModels = sanitizeEnabledModels(body.enabled_models, current.enabledModels);

    const requestedDefaultModel = toModel(body.default_model);
    const defaultModel =
      requestedDefaultModel && enabledModels.includes(requestedDefaultModel)
        ? requestedDefaultModel
        : enabledModels[0] ?? current.defaultModel;

    if (!enabledModels.includes(defaultModel)) {
      return NextResponse.json(
        { error: "The default model must be part of enabled_models." },
        { status: 400 }
      );
    }

    const nextInput: UpsertAiRuntimeSettingsInput = {
      temperature: toFiniteNumber(body.temperature) ?? current.temperature,
      topP: toFiniteNumber(body.top_p) ?? current.topP,
      maxOutputTokens: toFiniteNumber(body.max_output_tokens) ?? current.maxOutputTokens,
      frequencyPenalty:
        toFiniteNumber(body.frequency_penalty) ?? current.frequencyPenalty,
      presencePenalty: toFiniteNumber(body.presence_penalty) ?? current.presencePenalty,
      systemPromptEngine:
        typeof body.system_prompt_engine === "string"
          ? body.system_prompt_engine
          : current.systemPromptEngine,
      systemPromptCopilot:
        typeof body.system_prompt_copilot === "string"
          ? body.system_prompt_copilot
          : current.systemPromptCopilot,
      enabledModels,
      defaultModel,
    };

    const updated = await upsertAiRuntimeSettings(nextInput, guard.userId);

    await logAdminAction({
      adminUserId: guard.userId,
      adminEmail: guard.email,
      adminRole: guard.role,
      actionType: "update_ai_runtime_settings",
      payloadBefore: {
        temperature: current.temperature,
        top_p: current.topP,
        max_output_tokens: current.maxOutputTokens,
        frequency_penalty: current.frequencyPenalty,
        presence_penalty: current.presencePenalty,
        enabled_models: current.enabledModels,
        default_model: current.defaultModel,
      },
      payloadAfter: {
        temperature: updated.temperature,
        top_p: updated.topP,
        max_output_tokens: updated.maxOutputTokens,
        frequency_penalty: updated.frequencyPenalty,
        presence_penalty: updated.presencePenalty,
        enabled_models: updated.enabledModels,
        default_model: updated.defaultModel,
      },
      request,
    });

    return NextResponse.json({
      settings: {
        temperature: updated.temperature,
        top_p: updated.topP,
        max_output_tokens: updated.maxOutputTokens,
        frequency_penalty: updated.frequencyPenalty,
        presence_penalty: updated.presencePenalty,
        system_prompt_engine: updated.systemPromptEngine,
        system_prompt_copilot: updated.systemPromptCopilot,
        enabled_models: updated.enabledModels,
        default_model: updated.defaultModel,
        updated_at: updated.updatedAt,
      },
      model_catalog: AI_MODEL_CATALOG,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update AI runtime settings.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
